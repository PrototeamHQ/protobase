import { sql, Kysely } from 'kysely'
import { solveChallenge, type Challenge } from 'altcha-lib'
import { deriveKey } from 'altcha-lib/algorithms/web/sha'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { defineRoles, f, formSource, formTemplate, resource, view } from '@protobase/schema'
import { FieldInput, Row, Show, defaultFormPage, formPage } from '@protobase/layout'
import { Fragment } from '@protobase/layout/jsx-runtime'
import { createAdmin, startJobs, type JobsRuntime } from '@protobase/server'
import { captureSchemaSql } from '@protobase/server/internal/migrations'
import { openPostgresDatabase, postgresTemplateReady, statementTimeoutMs, type PostgresDatabase } from '../../test-support/postgres-database'
import { as, json, testAuthenticator } from '../../test-support/server'

// Workers poll on real timers, which a busy machine stretches.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })

const requests = resource('contact_requests')
  .table('contact_requests')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    name: f.text(),
    email: f.text().max(80),
    message: f.text().optional(),
    handled: f.boolean().default(false),
  })
  .primaryKey((r) => r.id)
  .validate((record) => (record.email?.includes('@') ? undefined : [{ field: 'email', message: 'Give an email address' }]))
  .history()

const products = resource('products').table('products').fields({ id: f.integer().readOnly(), name: f.text().filterable() }).primaryKey((r) => r.id)

// Places of an organization, and those of none, which everybody reads beside their own
const places = resource('places').table('places').fields({ id: f.integer().readOnly(), organization_id: f.integer().optional().readOnly(), name: f.text() }).primaryKey((r) => r.id).tenant((r) => r.organization_id).access({ readWithoutOrganization: () => true })

const roles = defineRoles<'contact_requests' | 'products' | 'call_notes' | 'places'>({
  admin: ['*'],
  // Change notes, one without reading what they say, the other without reading whether they were sent
  reviewer: ['call_notes.create', 'call_notes.update', { 'call_notes.read': ['id', 'about', 'state'] }],
  typist: ['call_notes.create', 'call_notes.update', { 'call_notes.read': ['id', 'answers'] }],
  // Change notes, but not what they say; and write notes they cannot change
  filer: ['call_notes.create', 'call_notes.read', { 'call_notes.update': ['about'] }],
  writer: ['call_notes.create', 'call_notes.read'],
  // Changes only the notes that were sent
  keeper: ['call_notes.create', 'call_notes.read', { 'call_notes.update': { filter: 'state = "sent"' } }],
  viewer: ['call_notes.read', 'products.read'],
  desk: ['call_notes.create', 'places.read', { 'products.read': { filter: 'name != "Secret pump"' } }],
  anonymous: [{ 'products.read': ['name'] }, { 'contact_requests.create': ['name', 'email', 'message'] }, { 'call_notes.create': ['answers'] }],
})

const requestsView = view<typeof requests>('contact_requests')
  .fields((r) => ({ name: r.name.label('Your name'), handled: r.handled.label('Handled') }))

const contact = formTemplate<typeof requests>('contact', {
  target: { resource: 'contact_requests', fields: ['name', 'email', 'message'] },
  access: 'public',
  title: 'Contact us',
  thanks: 'Thanks, we will reply within a day.',
})

// The same request, laid out: the address beside the name, asked with the message only for a question
const laidOut = formTemplate<typeof requests>('laid-out', {
  target: { resource: 'contact_requests' },
  access: 'public',
  layout: Fragment({ children: [Row({ children: [FieldInput({ source: 'name' }), FieldInput({ source: 'email' })] }), Show({ when: '@form.name != ""', children: FieldInput({ source: 'message' }) })] }),
  thanks: 'Thanks!',
})

// What the desk writes down while someone calls: a form for people who sign in, which visitors may not send though they may create notes
const notes = resource('call_notes').table('call_notes').fields({ id: f.integer().readOnly(), answers: f.json(), about: f.json().optional(), state: f.text().optional() }).primaryKey((r) => r.id)
const questions = resource('call').table('call').fields({ id: f.integer().readOnly(), caller: f.text() }).primaryKey((r) => r.id)
const asks = { thanks: 'Noted.', questions: ['caller'], resource: questions.toModel(), view: view<typeof questions>('call').toModel() }
const deskForms = formSource({
  find: async (_, { name, about }) => {
    if (name === 'call') return { ...asks, title: 'A call', access: 'signed_in', creates: { resource: 'call_notes', values: {}, answers: 'answers' } }
    if (name === 'walk-in') return { ...asks, title: 'A walk-in', access: 'public', creates: { resource: 'products', values: {}, answers: 'answers' } }
    // One address whose form is another for each kind of record it is about, and none without one
    if (name === 'visit' && (about === 'products' || about === 'contact_requests' || about === 'places')) return { ...asks, title: `A visit about ${about}`, access: 'signed_in', creates: { resource: 'call_notes', values: {}, answers: 'answers', about: 'about' } }
    return
  },
  // The first opens the config's form of that name. Nobody at the desk creates products, which the one for anyone makes
  list: async (_, { about }) => [
    { name: 'contact', title: 'Listed contact', access: 'signed_in', creates: 'call_notes' },
    ...(about === undefined
      ? [{ name: 'call', title: 'Listed call', access: 'signed_in' as const, creates: 'call_notes' }, { name: 'walk-in', title: 'Listed walk-in', access: 'public' as const, creates: 'products' }, { name: 'stock', title: 'Listed stock', access: 'signed_in' as const, creates: 'products' }]
      : [{ name: 'visit', title: 'Listed visit', access: 'signed_in' as const, creates: 'call_notes' }, { name: 'walk-in', title: 'Listed walk-in', access: 'public' as const, creates: 'products' }]),
  ],
})
// The source of another app on these tables, whose forms are opened again and finished later
const surveys = formSource({
  reopens: true,
  // The second names a resource for its files that the app does not have
  find: async (_, { name, submission }) => name === 'survey' || name === 'album' ? { ...asks, title: 'A survey', access: 'signed_in', creates: { resource: 'call_notes', values: {}, answers: 'answers', status: { field: 'state', draft: 'draft', sent: 'sent' } }, ...(name === 'album' && { files: { resource: 'photos', field: 'file', keys: submission === undefined ? {} as Record<string, string> : { caller: '1' } } }) } : undefined,
  list: async (trx) => (await sql<{ key: string; about: Array<{ resource: string; key: string }> | null }>`select id::text as key, about from call_notes where state = 'draft'`.execute(trx)).rows
    .map(({ key, about }) => ({ name: 'survey', title: 'A survey', access: 'signed_in', creates: 'call_notes', draft: { key, savedAt: '2027-01-02T00:00:00.000Z', about: about ?? [], answers: 'answers', status: 'state' } })),
})
// As an API key made for visitors signs in
const withVisitorKey: typeof testAuthenticator = async (request) =>
  request.headers.get('apikey') === 'visitors' ? { user: { id: '', roles: ['anonymous'] }, anonymous: true } : testAuthenticator(request)

// A shop's contact form: visitors send requests they cannot read back, behind a rate limit and a bot check.
describe.skipIf(!(await postgresTemplateReady('jobs')))('a public form through the API', () => {
  let pg: PostgresDatabase
  let db: Kysely<any>
  let app: Awaited<ReturnType<typeof createAdmin>>
  let secondApp: typeof app
  let surveyApp: typeof app
  let runtime: JobsRuntime
  const errors: unknown[] = []

  beforeAll(async () => {
    vi.stubEnv('PROTOBASE_FORMS_SECRET', 'forms secret')
    pg = await openPostgresDatabase('jobs')
    db = pg.db
    await pg.exec(`
      create table contact_requests (id integer generated always as identity primary key, name text not null, email text not null, message text, handled boolean not null default false);
      create table call_notes (id integer generated always as identity primary key, answers jsonb not null, about jsonb, state text);
      create table places (id integer primary key, organization_id integer, name text not null);
      create table products (id integer generated always as identity primary key, name text not null);
    `)
    await pg.exec(captureSchemaSql([requests.toModel()]))
    const instance = (formSources = [deskForms]) => createAdmin({ resources: [requests, products, notes, places], views: [requestsView], formTemplates: [contact, laidOut], formSources, db, authenticate: withVisitorKey, history: { days: 30 }, options: { statementTimeoutMs, roles }, formsDifficulty: { min: 1, max: 20 } })
    app = await instance()
    secondApp = await instance()
    surveyApp = await instance([surveys])
    runtime = await startJobs({ db, jobs: app.jobs, pollSeconds: 0.5, shutdownSeconds: 5, onError: (error) => errors.push(error) })
  })
  afterAll(async () => {
    await runtime?.stop()
    await pg?.close()
    vi.unstubAllEnvs()
    expect(errors).toEqual([])
  })

  const proof = async (name = 'contact') => {
    const challenge = (await (await app.request(`/api/forms/${name}:challenge`)).json()) as Challenge
    return { challenge, solution: (await solveChallenge({ challenge, deriveKey }))! }
  }
  const send = async (values: Record<string, unknown>, options: { proof?: unknown; from?: string; to?: typeof app } = {}) =>
    (options.to ?? app).request('/api/forms/contact', {
      method: 'POST',
      body: JSON.stringify({ values, proof: 'proof' in options ? options.proof : await proof() }),
      headers: { 'content-type': 'application/json', 'x-forwarded-for': options.from ?? '203.0.113.1' },
    })
  const stored = async () => (await sql<Record<string, unknown>>`select name, email, message, handled from contact_requests order by id`.execute(db)).rows

  it('takes a form that differs by the record it is about as it was opened', async () => {
    const { rows: [pump] } = await sql<{ id: number }>`insert into products (name) values ('Pump') returning id`.execute(db)
    const product = `products/${pump!.id}`
    const headers = as(undefined, 'admin')
    const opened = await app.request(`/api/forms/visit?about=${product}`, { headers })
    expect([opened.status, ((await opened.json()) as { title: string }).title]).toEqual([200, 'A visit about products'])
    const send = (body: object) => app.request('/api/forms/visit', json({ values: { caller: 'Dee' }, ...body }, headers))
    expect((await send({ about: product })).status).toBe(204)
    for (const body of [{}, { about: 'call_notes/1' }]) expect((await send(body)).status).toBe(404)
    // Found as that form too, whose question takes no file
    const upload = (query: string) => app.request(`/api/forms/visit:upload?field=caller${query}`, { method: 'POST', body: 'x', headers })
    expect([(await upload(`&about=${product}`)).status, (await upload('')).status]).toEqual([400, 404])
    const { rows } = await sql`delete from call_notes returning answers, about`.execute(db)
    expect(rows).toEqual([{ answers: { caller: 'Dee' }, about: [{ resource: 'products', key: String(pump!.id) }] }])
  })

  // Each route that takes a record, with what it answers for one its sender may read and for any other. The form's question
  // takes no file, which the upload says once the record passed
  const aboutRoutes: Array<[string, number, number, (about: string, headers: Record<string, string>) => Promise<Response>]> = [
    ['the list of forms', 200, 404, async (about, headers) => app.request(`/api/forms?about=${about}`, { headers })],
    ['the form', 200, 404, async (about, headers) => app.request(`/api/forms/visit?about=${about}`, { headers })],
    ['an upload', 400, 404, async (about, headers) => app.request(`/api/forms/visit:upload?field=caller&about=${about}`, { method: 'POST', body: 'x', headers })],
    ['a submission', 204, 422, async (about, headers) => app.request('/api/forms/visit', json({ values: { caller: 'Dee' }, about }, headers))],
  ]
  it.each(aboutRoutes)('%s is about no record its sender cannot read, also for a source that does not check it', async (_, taken, refused, ask) => {
    await sql`insert into products (name) values ('Shown pump'), ('Secret pump')`.execute(db)
    const { rows } = await sql<{ id: number }>`select id from products where name in ('Shown pump', 'Secret pump') order by name desc, id desc`.execute(db)
    const [shown, secret] = [rows[0]!.id, rows.at(-1)!.id]
    const answer = async (about: string) => {
      const response = await ask(about, as(undefined, 'desk'))
      return { status: response.status, body: await response.text() }
    }
    expect((await answer(`products/${shown}`)).status).toBe(taken)
    const unread = await answer(`products/${secret}`)
    expect([unread.status, unread.body]).toEqual([refused, expect.stringContaining('There is no such record')])
    // One that is not there, and a key of none, answer the same, so nobody learns which there are
    for (const key of ['999999', 'abc']) expect(await answer(`products/${key}`), key).toEqual(unread)
    await sql`delete from call_notes`.execute(db)
    await sql`delete from products`.execute(db)
  })

  it.each(aboutRoutes)('%s is about a record of no organization too, for who reads it beside those of their own', async (_, taken, refused, ask) => {
    await sql`insert into places values (1, null, 'Everywhere'), (2, 1, 'Ours'), (3, 2, 'Theirs')`.execute(db)
    const statuses: number[] = []
    for (const key of [1, 2, 3]) statuses.push((await ask(`places/${key}`, as(1, 'desk'))).status)
    expect(statuses).toEqual([taken, taken, refused])
    await sql`delete from call_notes`.execute(db)
    await sql`delete from places`.execute(db)
  })

  it.each(aboutRoutes)('%s tells nobody who is not signed in which records it is about', async (_, _taken, _refused, ask) => {
    const answer = async (about: string) => {
      const response = await ask(about, {})
      return { status: response.status, body: await response.text() }
    }
    const fitting = await answer('products/1')
    expect(fitting.status).toBe(401)
    expect(await answer('call_notes/1')).toEqual(fitting)
  })

  it.each(aboutRoutes.slice(1))('%s is refused to who may not send it before its record is looked at', async (_, _taken, _refused, ask) => {
    const { rows: [pump] } = await sql<{ id: number }>`insert into products (name) values ('Seen pump') returning id`.execute(db)
    for (const key of [pump!.id, 999999]) expect((await ask(`products/${key}`, as(undefined, 'viewer'))).status, String(key)).toBe(403)
    await sql`delete from products`.execute(db)
  })

  it('lists a form only where its name opens it, and opens each it lists', async () => {
    const { rows: [pump] } = await sql<{ id: number }>`insert into products (name) values ('Listed pump') returning id`.execute(db)
    const listed = async (role: string, query = '') => {
      const headers = as(undefined, role)
      const { forms } = (await (await app.request(`/api/forms${query}`, { headers })).json()) as { forms: Array<{ name: string }> }
      for (const { name } of forms) expect((await app.request(`/api/forms/${name}${query}`, { headers })).status, name).toBe(200)
      return forms
    }
    expect(await listed('desk')).toEqual([{ name: 'call', title: 'Listed call' }, { name: 'walk-in', title: 'Listed walk-in' }])
    expect(await listed('admin', `?about=products/${pump!.id}`)).toEqual([{ name: 'visit', title: 'Listed visit' }])
  })

  it('opens one filled in again only from a source that does so, for who reads all its answers', async () => {
    const at = (name: string, query = '') => (name === 'survey' ? surveyApp : app).request.bind(name === 'survey' ? surveyApp : app, `/api/forms/${name}${query}`)
    expect((await at('survey')(json({ values: { caller: 'Dee' } }, as(undefined, 'desk')))).status).toBe(204)
    const { rows: [note] } = await sql<{ id: number }>`select id from call_notes`.execute(db)
    const ask = (name: string, role: string, init: RequestInit = {}) => at(name, `?submission=${note!.id}`)({ headers: as(undefined, role), ...init })
    const { submission } = (await (await ask('survey', 'admin')).json()) as { submission: { etag: string; draft: boolean; answers: object } }
    expect(submission).toMatchObject({ draft: false, answers: { caller: 'Dee' } })
    const save = (role: string) => json({ values: { caller: 'Eve' } }, { ...as(undefined, role), 'if-match': submission.etag })
    // The desk's source takes no such key, so it would give its own form for any record of the resource they share
    expect([(await ask('call', 'admin')).status, (await ask('call', 'admin', save('admin'))).status]).toEqual([404, 404])
    // One reads no answers, the next not whether it was sent, so a draft would open to them as one that was,
    // and the last two may not change them
    for (const role of ['reviewer', 'typist', 'filer', 'writer']) expect([(await ask('survey', role)).status, (await ask('survey', role, save(role))).status], role).toEqual([403, 403])
    expect((await sql`select answers from call_notes`.execute(db)).rows).toEqual([{ answers: { caller: 'Dee' } }])
    expect((await ask('survey', 'admin', save('admin'))).status).toBe(204)
    // Nor is one that was sent made a draft again, whoever its source is of
    const { submission: sent } = (await (await ask('survey', 'admin')).json()) as { submission: { etag: string } }
    const again = await ask('survey', 'admin', json({ values: { caller: 'Flo' }, draft: true }, { ...as(undefined, 'admin'), 'if-match': sent.etag }))
    expect([again.status, ((await again.json()) as { detail: string }).detail]).toEqual([422, 'A form that was sent is no draft again'])
    expect((await sql`delete from call_notes returning answers, state`.execute(db)).rows).toEqual([{ answers: { caller: 'Eve' }, state: 'sent' }])
  })

  it('opens and saves none whose files cannot be found, and keeps its answers', async () => {
    const { rows: [{ id }] } = (await sql`insert into call_notes (answers, state) values ('{"caller": "Dee"}', 'sent') returning id`.execute(db)) as { rows: [{ id: number }] }
    const admin = as(undefined, 'admin')
    const { submission } = (await (await surveyApp.request(`/api/forms/survey?submission=${id}`, { headers: admin })).json()) as { submission: { etag: string } }
    const at = `/api/forms/album?submission=${id}`
    expect((await surveyApp.request(at, { headers: admin })).status).toBe(403)
    expect((await surveyApp.request(at, json({ values: { caller: 'Eve' } }, { ...admin, 'if-match': submission.etag }))).status).toBe(403)
    expect((await sql`delete from call_notes returning answers`.execute(db)).rows).toEqual([{ answers: { caller: 'Dee' } }])
  })

  it('may be finished later only by who reads whether it was sent, and may change its answers', async () => {
    for (const [role, may] of [['admin', true], ['typist', false], ['reviewer', false], ['filer', false], ['writer', false], ['keeper', false]] as const) {
      const form = await surveyApp.request('/api/forms/survey', { headers: as(undefined, role) })
      expect([form.status, ((await form.json()) as { drafts?: boolean }).drafts ?? false], role).toEqual([200, may])
      expect((await surveyApp.request('/api/forms/survey', json({ values: {}, draft: true }, as(undefined, role)))).status, role).toBe(may ? 200 : 403)
    }
    for (const draft of ['true', 1, null]) expect((await surveyApp.request('/api/forms/survey', json({ values: {}, draft }, as(undefined, 'admin')))).status, String(draft)).toBe(400)
    // Listed for nobody it would not open for, as for someone whose role was changed since
    const { rows: [{ id }] } = (await sql`select id from call_notes`.execute(db)) as { rows: [{ id: number }] }
    for (const [role, may] of [['admin', true], ['typist', false], ['reviewer', false], ['filer', false], ['writer', false], ['keeper', false]] as const) {
      const ask = async (address: string) => surveyApp.request(`/api/forms${address}`, { headers: as(undefined, role) })
      const { forms } = (await (await ask('')).json()) as { forms: object[] }
      expect([forms.length, (await ask(`/survey?submission=${id}`)).status], role).toEqual(may ? [1, 200] : [0, 403])
    }
    expect((await sql`delete from call_notes returning state`.execute(db)).rows).toEqual([{ state: 'draft' }])
  })

  it('lists the drafts about a record of no organization too, for who reads it beside those of their own', async () => {
    await sql`insert into places values (1, null, 'Everywhere'), (2, 1, 'Ours'), (3, 2, 'Theirs')`.execute(db)
    await sql`insert into call_notes (answers, state, about) select '{}', 'draft', jsonb_build_array(jsonb_build_object('resource', 'places', 'key', id::text)) from places order by id`.execute(db)
    const { rows: notes } = await sql<{ id: number }>`select id from call_notes order by id`.execute(db)
    const { forms } = (await (await surveyApp.request('/api/forms', { headers: as(1, 'admin') })).json()) as { forms: Array<{ draft: { key: string } }> }
    expect(forms.map(({ draft }) => draft.key)).toEqual(notes.slice(0, 2).map(({ id }) => String(id)))
    await sql`delete from call_notes`.execute(db)
    await sql`delete from places`.execute(db)
  })

  it('tells a visitor with a key nothing of the forms for people who sign in', async () => {
    const ask = async (address: string, init: RequestInit = {}) => app.request(`/api/forms${address}`, { ...init, headers: { apikey: 'visitors' } })
    // They may create what these forms make, which is no right to the forms
    const list = await ask('')
    expect([list.status, await list.text()]).toEqual([401, expect.not.stringContaining('visit')])
    const form = await ask('/call')
    expect([form.status, await form.text()]).toEqual([404, expect.not.stringContaining('caller')])
    expect((await ask('/call:upload?field=caller', { method: 'POST', body: 'x' })).status).toBe(404)
    expect((await ask('/contact')).status).toBe(200)
  })

  it('describes the form with its fields alone, as /meta would give them', async () => {
    const response = await app.request('/api/forms/contact')
    expect(response.status).toBe(200)
    const body = (await response.json()) as { resource: { fields: Record<string, unknown> }; view: { fields: Record<string, unknown> } } & Record<string, unknown>
    expect(body).toMatchObject({ name: 'contact', title: 'Contact us', fields: ['name', 'email', 'message'], thanks: 'Thanks, we will reply within a day.' })
    expect(Object.keys(body.resource.fields).sort()).toEqual(['email', 'id', 'message', 'name'])
    expect(body.resource.fields.email).toMatchObject({ readOnly: false })
    expect(body.view).toMatchObject({ fields: { name: { label: 'Your name' } }, createPage: defaultFormPage(['name', 'email', 'message']) })
    const laid = (await (await app.request('/api/forms/laid-out')).json()) as { fields: string[]; view: { createPage: unknown } }
    expect(laid.fields).toEqual(['name', 'email', 'message'])
    expect(laid.view.createPage).toEqual(formPage(laidOut.model.layout as never))
    expect((await app.request('/api/forms/newsletter')).status).toBe(404)
    expect((await app.request('/api/forms/newsletter:challenge')).status).toBe(404)
  })

  it('creates the record from a solved check, and shows the visitor nothing of it', async () => {
    const response = await send({ name: 'Ada', email: 'ada@example.com', message: 'Do you ship to Utrecht?' })
    expect([response.status, await response.text()]).toEqual([204, ''])
    expect(await stored()).toEqual([{ name: 'Ada', email: 'ada@example.com', message: 'Do you ship to Utrecht?', handled: false }])
  })

  it('refuses a submission without a solved check, or with one already used', async () => {
    for (const bad of [undefined, 'proof', { challenge: {}, solution: {} }]) {
      const response = await send({ name: 'Bot', email: 'bot@example.com' }, { proof: bad, from: '203.0.113.2' })
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ type: 'urn:protobase:problem:bot-check-failed' })
    }
    const used = await proof()
    expect((await send({ name: 'Bea', email: 'bea@example.com' }, { proof: used, from: '203.0.113.2' })).status).toBe(204)
    const again = await send({ name: 'Bea', email: 'bea@example.com' }, { proof: used, from: '203.0.113.2' })
    expect(again.status).toBe(400)
    expect((await again.json()).detail).toContain('already used')
    const elsewhere = await send({ name: 'Bea', email: 'bea@example.com' }, { proof: used, from: '203.0.113.5', to: secondApp })
    expect([elsewhere.status, (await elsewhere.json()).detail]).toEqual([400, expect.stringContaining('already used')])
    expect((await stored()).map((row) => row.name)).toEqual(['Ada', 'Bea'])
  })

  it('takes only the form fields, and answers the problems of a create on their fields', async () => {
    const unlisted = await send({ name: 'Eve', email: 'eve@example.com', handled: true }, { from: '203.0.113.3' })
    expect(unlisted.status).toBe(400)
    expect((await unlisted.json()).errors).toEqual([expect.objectContaining({ field: 'handled' })])
    const invalid = await send({ name: 'Eve', email: 'eve at example' }, { from: '203.0.113.3' })
    expect(invalid.status).toBe(400)
    expect((await invalid.json()).errors).toEqual([expect.objectContaining({ field: 'email', message: 'Give an email address' })])
    const missing = await send({ name: 'Eve' }, { from: '203.0.113.3' })
    expect((await missing.json()).errors).toEqual([expect.objectContaining({ field: 'email', code: 'required' })])
    expect(await stored()).toHaveLength(2)
  })

  it('refuses a client a sixth submission within a minute, but not another client', async () => {
    for (let i = 0; i < 5; i++) expect((await send({ name: `Spam ${i}`, email: 'spam@example.com' }, { from: '198.51.100.9' })).status).toBe(204)
    const refused = await send({ name: 'Spam 5', email: 'spam@example.com' }, { from: '198.51.100.9' })
    expect(refused.status).toBe(429)
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(await refused.json()).toMatchObject({ type: 'urn:protobase:problem:too-many-submissions' })
    expect((await send({ name: 'Cy', email: 'cy@example.com' }, { from: '198.51.100.10' })).status).toBe(204)
  })

  it('makes one record of a solved check sent to two instances at once', async () => {
    const used = await proof()
    const sent = await Promise.all([app, secondApp].map((to) => send({ name: 'Twin', email: 'twin@example.com' }, { proof: used, from: '203.0.113.4', to })))
    expect(sent.map((response) => response.status).sort()).toEqual([204, 400])
    expect((await stored()).filter((row) => row.name === 'Twin')).toHaveLength(1)
  })

  it('keeps the create anywhere else from visitors: the API, batches and /meta', async () => {
    const body = JSON.stringify({ name: 'Mallory', email: 'm@example.com' })
    expect((await app.request('/api/v1/contact_requests', { method: 'POST', body, headers: { 'content-type': 'application/json' } })).status).toBe(404)
    const batch = JSON.stringify({ ops: [{ op: 'create', resource: 'contact_requests', data: { name: 'Mallory', email: 'm@example.com' } }] })
    expect((await app.request('/api/v1:batchWrite', { method: 'POST', body: batch, headers: { 'content-type': 'application/json' } })).status).toBe(401)
    const meta = (await (await app.request('/api/meta')).json()) as { resources: Array<{ name: string }>; views: Array<Record<string, unknown>> }
    expect(meta.resources.map((model) => model.name)).toEqual(['products'])
    const admin = (await (await app.request('/api/meta', { headers: as(undefined, 'admin') })).json()) as { views: Array<Record<string, unknown>> }
    expect(admin.views.find((item) => item.resource === 'contact_requests')).toBeDefined()
  })

  it('takes a form for people who sign in from who may only create its record, and from no visitor', async () => {
    const send = (headers: Record<string, string> = {}) => app.request('/api/forms/call', json({ values: { caller: 'Dee' } }, headers))
    const kept = async () => (await sql`select answers from call_notes`.execute(db)).rows
    expect([(await send()).status, (await send({ apikey: 'visitors' })).status, await kept()]).toEqual([401, 404, []])
    expect((await send(as(undefined, 'desk'))).status).toBe(204)
    expect(await kept()).toEqual([{ answers: { caller: 'Dee' } }])
  })

  it('keeps each submission in the history, made by a visitor', async () => {
    const kept = async () => Number((await sql<{ count: string }>`select count(*)::text as count from changes.history`.execute(db)).rows[0]!.count)
    await vi.waitFor(async () => expect(await kept()).toBe((await stored()).length), { timeout: 15_000, interval: 25 })
    const response = await app.request('/api/v1/contact_requests/1:history', { headers: as(undefined, 'admin') })
    const { items } = (await response.json()) as { items: Array<Record<string, unknown>> }
    expect(items).toEqual([expect.objectContaining({ operation: 'create', actor: { id: '', name: 'Visitor' } })])
  })
})
