import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { rolesWithoutCompanies, serve, setupTimeoutMs } from './business-modules-support'

type Served = Awaited<ReturnType<typeof serve>>

const inDelft = { 'companies.read': { filter: 'city = "Delft"' } }

describe.skipIf(!(await postgresTemplateReady('empty')))('a form filled in about a record', () => {
  let app: Served
  let books: Awaited<ReturnType<Served['as']>>
  beforeAll(async () => {
    const uploads = await mkdtemp(path.join(tmpdir(), 'protobase-form-about-'))
    vi.stubEnv('PROTOBASE_FILES_PRIVATE', `file://${uploads}`)
    app = await serve(`currencies(), contacts(), forms({ about: [{ resource: 'companies', label: 'Company' }] })`, { ...rolesWithoutCompanies, customer: ['form_submissions.read', 'form_submissions.create', 'form_versions.read', inDelft], clerk: ['form_submissions.create'], technician: ['form_submissions.create', 'form_submissions.read', 'form_answers.read', inDelft] })
    books = await app.as('books')
    return async () => {
      await app.stop()
      vi.unstubAllEnvs()
      await rm(uploads, { recursive: true, force: true })
    }
  }, setupTimeoutMs)

  const made = async (route: string, body: object) => {
    const answer = await books(route, body)
    expect(answer.status, JSON.stringify(answer.body)).toBe(201)
    return answer.body
  }
  const ask = async (address: string, as: 'books' | 'kim' | 'tim', body?: object) => {
    const response = await app.request(`/api/forms${address}`, { as, ...(body && { body }) })
    return { status: response.status, body: response.status === 204 ? undefined : await response.json() }
  }
  const linked = async (as: typeof books, submission: string) => {
    const { status, body } = await as(`form_links?filter=${encodeURIComponent(`submission_id = ${submission}`)}`)
    expect(status, JSON.stringify(body)).toBe(200)
    return body.items.map(({ record_key: key }: { record_key: string }) => key)
  }
  const published = async (name: string, about?: string, more: object[] = []) => {
    const template = await made('form_templates', { name, ...(about && { about }) })
    await made('form_questions', { template_id: template.id, position: 1, label: 'Notes', type: 'text' })
    for (const [index, question] of more.entries()) await made('form_questions', { template_id: template.id, position: index + 2, ...question })
    expect((await books(`form_templates/${template.id}:create`, { action: 'publish' })).status).toBe(201)
    return template
  }

  it('is offered for its record, sent about it and listed by it, for who may read that record', async () => {
    await published('Inspection', 'companies')
    await published('Van check')
    // Listed by its name, whatever its address was made from
    const renamed = await published('Zebra', 'companies')
    expect((await books(`form_templates/${renamed.id}`, { name: 'Audit' }, 'PATCH')).status).toBe(200)
    const company = await made('companies', { name: 'Bakery', country_code: 'NL', city: 'Utrecht' })
    const about = `companies/${company.id}`

    expect((await ask(`?about=${about}`, 'books')).body).toEqual({ about: { resource: 'companies', key: String(company.id), label: 'Company: Bakery' }, forms: [{ name: 'zebra', title: 'Audit' }, { name: 'inspection', title: 'Inspection' }] })
    expect((await ask('', 'books')).body).toEqual({ forms: [{ name: 'van-check', title: 'Van check' }] })
    expect((await ask(`/inspection?about=${about}`, 'books')).body).toMatchObject({ title: 'Inspection', about: { label: 'Company: Bakery' } })

    expect((await ask('/inspection', 'books', { values: { notes: 'Fine' }, about })).status).toBe(204)
    const links = await books(`form_submissions?filter=${encodeURIComponent(`related(id, form_links.submission_id, (record_key = "${company.id}" AND resource = "companies"))`)}`)
    expect(links.body.items).toEqual([expect.objectContaining({ title: 'Inspection', has_about: true })])

    // The clerk fills in forms but reads no companies, so they learn nothing of one, whichever way they ask
    for (const address of [`?about=${about}`, `/inspection?about=${about}`, '?about=companies/999999']) expect((await ask(address, 'kim')).status, address).toBe(404)
    const unread = await ask('/inspection', 'kim', { values: { notes: 'Fine' }, about })
    const missing = await ask('/inspection', 'books', { values: { notes: 'Fine' }, about: 'companies/999999' })
    // No key of a company, and another way to write this one's, which its page would not find the form by
    for (const key of ['abc', `0${company.id}`, '9'.repeat(30), `${company.id},1`]) {
      expect((await ask(`?about=companies/${key}`, 'books')).status, key).toBe(404)
      expect((await ask(`/inspection?about=companies/${key}`, 'books')).status, key).toBe(404)
      expect((await ask('/inspection', 'books', { values: { notes: 'Fine' }, about: `companies/${key}` })).body.detail, key).toContain('There is no such record')
    }
    for (const { status, body } of [unread, missing]) expect([status, body.detail]).toEqual([422, expect.stringContaining('There is no such record')])
  })

  it('is about records of its own resource only, and a form of its own about none', async () => {
    await published('Survey', 'companies')
    await published('Tool check')
    const company = await made('companies', { name: 'Garage', country_code: 'NL', city: 'Utrecht' })
    expect((await ask('/survey?about=tags/1', 'books')).status).toBe(404)
    expect((await ask('/survey', 'books', { values: {}, about: 'tags/1' })).status).toBe(404)
    const { body: { version } } = await ask('/survey', 'books')
    expect((await books('form_submissions', { version_id: version, answers: {}, about: [{ resource: 'tags', key: '1' }] })).body.detail).toContain('This form is about a record of companies')
    for (const body of [undefined, { values: {}, about: `companies/${company.id}` }]) expect((await ask(`/tool-check${body ? '' : `?about=companies/${company.id}`}`, 'books', body)).status).toBe(404)
  })

  it('is not for a record its sender may not read, among those of a resource they read', async () => {
    await published('Visit', 'companies')
    const [near, far] = [await made('companies', { name: 'Near', country_code: 'NL', city: 'Delft' }), await made('companies', { name: 'Far', country_code: 'NL', city: 'Breda' })]
    const send = (key: string) => ask('/visit', 'tim', { values: { notes: 'Fine' }, about: `companies/${key}` })
    expect((await send(near.id)).status).toBe(204)
    const refused = await send(far.id)
    expect([refused.status, refused.body.detail]).toEqual([422, expect.stringContaining('There is no such record')])
    expect([(await ask(`/visit?about=companies/${near.id}`, 'tim')).status, (await ask(`/visit?about=companies/${far.id}`, 'tim')).status]).toEqual([200, 404])
  })

  it('takes no file about a record its sender may not read', async () => {
    await published('Photo visit', 'companies', [{ label: 'Boiler', type: 'photo' }])
    const [near, far] = [await made('companies', { name: 'Near', country_code: 'NL', city: 'Delft' }), await made('companies', { name: 'Far', country_code: 'NL', city: 'Breda' })]
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52])
    const upload = async (key: string) => (await app.request(`/api/forms/photo-visit:upload?field=boiler&name=a.png&about=companies/${key}`, { as: 'tim', raw: png, type: 'image/png' })).status
    expect([await upload(near.id), await upload(far.id), await upload('999999'), await upload('abc')]).toEqual([201, 404, 404, 404])
  })

  it('is gone on with only while its maker may read its record, whichever way', async () => {
    await published('Boiler visit', 'companies', [{ label: 'Boiler', type: 'photo' }, { label: 'Customer', type: 'signature' }])
    const company = await made('companies', { name: 'Moves', country_code: 'NL', city: 'Delft' })
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52])
    const begun = await ask('/boiler-visit', 'tim', { values: {}, about: `companies/${company.id}`, draft: true })
    const at = `/boiler-visit?submission=${begun.body.submission}`
    const upload = (question: string) => app.request(`/api/forms/boiler-visit:upload?field=${question}&name=a.png&submission=${begun.body.submission}`, { as: 'tim', raw: png, type: 'image/png' })
    let etag = '"none"'
    const save = (values: object, draft: boolean) => app.request(`/api/forms${at}`, { as: 'tim', headers: { 'if-match': etag }, body: { values, draft } })
    const customer = ((await (await upload('customer')).json()) as { value: string }).value
    const reopen = async () => {
      const { status, body } = await ask(at, 'tim')
      etag = body.submission?.etag ?? etag
      return status
    }
    // Each way to go on with it, signing it last, as it is locked then
    const ways: Array<[string, number, () => Promise<number>]> = [
      ['opened', 200, reopen],
      ['given a photo', 201, async () => (await upload('boiler')).status],
      ['saved', 200, async () => (await save({ notes: 'Busy' }, true)).status],
      ['opened again', 200, reopen],
      ['signed', 204, async () => (await save({ customer }, false)).status],
    ]
    const drafts = async () => (await ask('', 'tim')).body.forms.filter(({ name }: { name: string }) => name === 'boiler-visit').length
    const move = async (city: string) => expect((await books(`companies/${company.id}`, { city }, 'PATCH')).status).toBe(200)
    expect(await drafts()).toBe(1)
    await move('Breda')
    expect(await drafts()).toBe(0)
    for (const [way, , go] of ways) expect(await go(), way).toBe(404)
    // Nor through the API, past the form's page
    const direct = await (await app.as('tim'))(`form_submissions/${begun.body.submission}`, { status: 'submitted' }, 'PATCH')
    expect([direct.status, direct.body.errors]).toEqual([400, [expect.objectContaining({ field: 'status', code: 'read-only' })]])
    await move('Delft')
    for (const [way, done, go] of ways) expect(await go(), way).toBe(done)
  })

  it('tells who reads what was sent of no record they may not read', async () => {
    const { id: template } = await published('Secret visit', 'companies')
    const [near, far] = [await made('companies', { name: 'Near', country_code: 'NL', city: 'Delft' }), await made('companies', { name: 'Far', country_code: 'NL', city: 'Breda' })]
    const { body: { version } } = await ask('/secret-visit', 'books')
    const { id } = await made('form_submissions', { version_id: version, answers: {}, about: [near, far].map((company) => ({ resource: 'companies', key: String(company.id) })) })
    const ann = await app.as('ann')
    for (const as of [ann, books]) {
      const one = await as(`form_submissions/${id}`)
      expect(one.body).toMatchObject({ id, has_about: true })
      for (const { body } of [one, await as(`form_submissions?filter=${encodeURIComponent(`template_id = ${template}`)}`)]) expect(JSON.stringify(body)).not.toContain('"about"')
    }
    const history = await ann(`form_submissions/${id}:history`)
    expect(history.status, JSON.stringify(history.body)).toBe(200)
    expect(JSON.stringify(history.body)).not.toContain('companies')
    expect(await linked(books, id)).toEqual([String(near.id), String(far.id)])
    // Nor by asking for the links, or for the forms about a record
    expect((await ann(`form_links?filter=${encodeURIComponent(`submission_id = ${id}`)}`)).status).toBe(404)
    expect((await ann(`form_submissions?filter=${encodeURIComponent(`related(id, form_links.submission_id, (record_key = "${far.id}" AND resource = "companies"))`)}`)).status).toBe(400)
  })

  it('is sent to the form it was opened as, or to none', async () => {
    const template = await published('Changed', 'companies')
    const company = await made('companies', { name: 'Changed', country_code: 'NL', city: 'Delft' })
    const { body: { version } } = await ask('/changed', 'books')
    await app.database.exec(`update forms.templates set about = null where id = ${template.id}`)
    expect((await ask('/changed', 'books', { version, values: { notes: 'Fine' }, about: `companies/${company.id}` })).status).toBe(404)
    expect((await ask('/changed', 'books', { version: '999999', values: { notes: 'Fine' } })).status).toBe(404)
  })

  it('names every record it is about once it is opened again', async () => {
    await published('Round', 'companies')
    const { body: { version } } = await ask('/round', 'books')
    const [one, other] = [await made('companies', { name: 'One', country_code: 'NL', city: 'Delft' }), await made('companies', { name: 'Other', country_code: 'NL', city: 'Breda' })]
    const { id } = await made('form_submissions', { version_id: version, answers: {}, about: [one, other].map((company) => ({ resource: 'companies', key: String(company.id) })) })
    const { body } = await ask(`/round?submission=${id}`, 'books')
    expect([body.about.label, body.submission.about.map(({ label }: { label: string }) => label)]).toEqual(['Company: One', ['Company: One', 'Company: Other']])
  })

  it('names no record to who may not read its links, also who began it', async () => {
    await published('Van round', 'companies')
    const near = await made('companies', { name: 'Near', country_code: 'NL', city: 'Delft' })
    const begun = await ask('/van-round', 'tim', { values: { notes: 'Later' }, about: `companies/${near.id}`, draft: true })
    expect(begun.status, JSON.stringify(begun.body)).toBe(200)
    const { status, body } = await ask(`/van-round?submission=${begun.body.submission}`, 'tim')
    expect([status, body.about, body.submission]).toEqual([200, undefined, { key: begun.body.submission, etag: expect.any(String), draft: true, answers: { notes: 'Later' } }])
    // Nor by which record it is listed for, while it is there among all they began
    const drafts = async (as: 'books' | 'tim', query: string) => (await ask(query, as)).body.forms.filter(({ name, draft }: { name: string; draft?: object }) => name === 'van-round' && draft).map(({ draft }: { draft: { key: string } }) => draft.key)
    expect([await drafts('tim', `?about=companies/${near.id}`), await drafts('tim', '')]).toEqual([[], [begun.body.submission]])
    const told = (await ask('/van-round', 'books', { values: {}, about: `companies/${near.id}`, draft: true })).body.submission
    expect(await drafts('books', `?about=companies/${near.id}`)).toEqual([told])
    expect((await ask(`/van-round?submission=${told}`, 'books')).body.about).toMatchObject({ key: String(near.id) })
  })

  it('stays as it was filled in, with its link, once its record is deleted', async () => {
    const { id: template } = await published('Farewell', 'companies')
    const company = await made('companies', { name: 'Gone', country_code: 'NL', city: 'Delft' })
    const about = `companies/${company.id}`
    expect((await ask('/farewell', 'books', { values: { notes: 'Fine' }, about })).status).toBe(204)
    expect((await books(about, undefined, 'DELETE')).status).toBe(204)
    const { body: { items: [kept] } } = await books(`form_submissions?filter=${encodeURIComponent(`template_id = ${template}`)}`)
    expect(kept).toMatchObject({ title: 'Farewell', answers: { notes: 'Fine' }, has_about: true })
    expect(await linked(books, kept.id)).toEqual([String(company.id)])
    // No other is filled in about it
    expect((await ask('/farewell', 'books', { values: { notes: 'Fine' }, about })).status).toBe(422)
  })

  it('is checked the same when it is made through the API', async () => {
    await published('Audit trail', 'companies')
    const { body: { version } } = await ask('/audit-trail', 'books')
    const [near, far] = [await made('companies', { name: 'Near', country_code: 'NL', city: 'Delft' }), await made('companies', { name: 'Far', country_code: 'NL', city: 'Breda' })]
    const ann = await app.as('ann')
    const about = (...keys: Array<string | number>) => ann('form_submissions', { version_id: version, answers: {}, about: keys.map((key) => ({ resource: 'companies', key: String(key) })) })
    const taken = await about(near.id)
    expect(taken.status, JSON.stringify(taken.body)).toBe(201)
    const refused = async (...keys: Array<string | number>) => {
      const { status, body } = await about(...keys)
      return [status, body.errors?.[0]?.field, body.errors?.[0]?.message]
    }
    expect(await refused(near.id, far.id)).toEqual([422, 'about', 'There is no such record'])
    expect(await refused(near.id, near.id)).toEqual([422, 'about', 'A record is there twice'])
    expect(await refused(...Array.from({ length: 21 }, (_, index) => index + 1))).toEqual([422, 'about', 'A form is about 20 records at most'])
  })

  it('is made through the API by nobody who is not signed in', async () => {
    await published('Visit report', 'companies')
    const { body: { version } } = await ask('/visit-report', 'books')
    const company = await made('companies', { name: 'Open', country_code: 'NL', city: 'Delft' })
    const sent = { version_id: version, answers: {}, about: [{ resource: 'companies', key: String(company.id) }] }
    expect((await app.request('/api/v1/form_submissions', { body: sent })).status).toBe(401)
    expect((await books(`form_submissions?filter=${encodeURIComponent(`version_id = ${version}`)}`)).body.items).toEqual([])
  })

  it('is no longer filled in once the app names its resource no more, and what was sent stays', async () => {
    const template = await published('Tag check', 'companies')
    const company = await made('companies', { name: 'Kept', country_code: 'NL', city: 'Delft' })
    expect((await ask('/tag-check', 'books', { values: { notes: 'Fine' }, about: `companies/${company.id}` })).status).toBe(204)
    const { body: { version } } = await ask('/tag-check', 'books')
    const draft = (await ask('/tag-check', 'books', { values: {}, draft: true })).body.submission
    const listed = async () => (await ask('', 'books')).body.forms.filter(({ name }: { name: string }) => name === 'tag-check').length
    expect(await listed()).toBe(1)
    // As after an update that took the resource out of the options
    await app.database.exec(`update forms.templates set about = 'tags' where id = ${template.id}`)
    const about = `tags/${(await made('tags', { name: 'Urgent', color: 'red' })).id}`

    expect((await ask(`?about=${about}`, 'books')).body.forms).toEqual([])
    expect(await listed()).toBe(0)
    expect((await books(`form_submissions/${draft}`, { status: 'submitted' }, 'PATCH')).status).toBe(400)
    for (const address of ['/tag-check', `/tag-check?about=${about}`, `/tag-check?submission=${draft}`]) expect((await ask(address, 'books')).status, address).toBe(404)
    for (const body of [{ values: { notes: 'Fine' } }, { values: { notes: 'Fine' }, about }]) expect((await ask('/tag-check', 'books', body)).status).toBe(404)
    const direct = await books('form_submissions', { version_id: version, answers: {} })
    expect([direct.status, direct.body.errors]).toEqual([422, [expect.objectContaining({ field: 'version_id', message: 'This form is no longer filled in' })]])
    const { body: { items } } = await books(`form_submissions?filter=${encodeURIComponent(`template_id = ${template.id}`)}`)
    const sent = items.filter(({ status }: { status: string }) => status === 'submitted')
    expect(sent).toEqual([expect.objectContaining({ title: 'Tag check', has_about: true })])
    expect(await linked(books, sent[0].id)).toEqual([String(company.id)])
  })

  it('opens each form it lists', async () => {
    const company = await made('companies', { name: 'Listed', country_code: 'NL', city: 'Delft' })
    for (const query of ['', `?about=companies/${company.id}`]) {
      const { forms } = (await ask(query, 'books')).body
      expect(forms.length).toBeGreaterThan(0)
      for (const { name } of forms) expect((await ask(`/${name}${query}`, 'books')).status, name).toBe(200)
    }
  })

  it('is for people who sign in, as a visitor reads no record', async () => {
    const refused = { status: 422, body: { errors: [{ field: 'about', message: 'Only people who sign in can fill in a form about a record' }] } }
    expect(await books('form_templates', { name: 'Open', about: 'companies', access: 'public' })).toMatchObject(refused)
    const closed = await published('Closed', 'companies')
    expect(await books(`form_templates/${closed.id}`, { access: 'public' }, 'PATCH')).toMatchObject(refused)
  })

  it('has its button and its list on the page of the record', async () => {
    const { views } = (await (await app.request('/api/meta', { as: 'books' })).json()) as { views: Array<{ resource: string; actions: unknown[]; layout: unknown[] }> }
    const companies = views.find(({ resource }) => resource === 'companies')!
    expect(companies.actions).toContainEqual(expect.objectContaining({ name: 'fill_in_form', run: { kind: 'link', to: { kind: 'form', about: { resource: 'companies', key: '{{id}}' } } } }))
    expect(companies.layout).toContainEqual(expect.objectContaining({ kind: 'related', title: 'Forms', resource: 'form_submissions' }))
  })
})
