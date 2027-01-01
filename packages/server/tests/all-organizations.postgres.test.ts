import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { defineRoles, f, resource, type ResourceModel } from '@protobase/schema'
import { addMember, createOrganization } from '../src/better-auth/organizations/host'
import { createUser, setUserRole } from '../src/better-auth/users'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../../test-support/postgres-database'
import { password, serveMcp } from './support/mcp-app'

// Reading every organization, `<resource>.read.all_organizations`, on real Postgres with the app's own sign-in: who
// reads the records of other organizations and of none, and that nobody else does, by any way a record is read.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 })

const tickets = resource('tickets')
  .table('tickets')
  .fields({
    id: f.integer().filterable().sortable(),
    organization_id: f.text().optional().filterable(),
    subject: f.text().filterable().sortable(),
    status: f.enum(['open', 'closed']).filterable(),
    minutes: f.integer().filterable(),
    opened_at: f.timestamp().filterable().sortable(),
    build_id: f.relation('builds').optional().filterable(),
    release: f.text().lookup({ via: 'build_id', field: 'release' }).filterable().sortable(),
    latest_note: f.text().lookup({ from: 'notes', via: 'ticket_id', field: 'body', sort: ['id desc'] }),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .search((r) => [r.subject])
const builds = resource('builds')
  .table('builds')
  .fields({ id: f.integer().filterable().sortable(), organization_id: f.text().filterable(), release: f.text().filterable().sortable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
// A note is read by who reads its ticket
const notes = resource('notes')
  .table('notes')
  .fields({ id: f.integer().filterable().sortable(), organization_id: f.text().optional().filterable(), ticket_id: f.relation('tickets').filterable(), body: f.text() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.ticket_id, 'read')
// Lists every organization a person is a member of
const deploys = resource('deploys')
  .table('deploys')
  .fields({
    id: f.integer().filterable().sortable(),
    organization_id: f.text().filterable(),
    build_id: f.relation('builds').filterable(),
    release: f.text().lookup({ via: 'build_id', field: 'release' }).filterable(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id, { across: 'memberships' })

const roles = defineRoles<'tickets' | 'builds' | 'notes' | 'deploys'>({
  admin: ['*'],
  reader: ['*.read', 'tickets.*'],
  basic: ['tickets.read', 'builds.read', 'notes.read', 'deploys.read'],
  shipper: ['deploys.read'],
  support: ['tickets.read.all_organizations', 'tickets.update', 'tickets.create', 'tickets.delete', 'builds.read.all_organizations', 'notes.read.all_organizations'],
  clerk: ['tickets.read.all_organizations', 'builds.read', 'notes.read'],
  duty: ['tickets.read', 'tickets.update', { 'tickets.read.all_organizations': { filter: 'status = "open"' } }],
  triage: [{ 'tickets.read.all_organizations': { fields: ['organization_id', 'subject', 'status'], filter: 'status = "open"' } }],
})
const labels = { admin: 'Admin', reader: 'Reader', basic: 'Basic', shipper: 'Shipper', duty: 'Duty', support: 'Support', clerk: 'Clerk', triage: 'Triage' }

type Served = Awaited<ReturnType<typeof serveMcp>>
type Row = Record<string, unknown> & { id: number }

const everyTicket = [1, 2, 3, 4, 5]
const ofAcme = [1, 2]
const ofGlobex = [3]
const ofNone = 5

describe.skipIf(!(await postgresTemplateReady('auth')))('reading every organization', () => {
  let database: PostgresDatabase
  let pool: pg.Pool
  let served: Served
  let acme: string
  let globex: string
  const tokens: Record<string, string> = {}

  // The bearer token of a new session of theirs, working in `organization`, or in none
  const signIn = async (name: string, organization?: string) => {
    const cookie = await served.signIn(`${name}@example.com`)
    if (organization) expect((await served.request('/api/auth/organization/switch', { cookie, body: { organizationId: organization } })).status).toBe(200)
    const answer = await served.request('/api/auth/token', { cookie })
    return ((await answer.json()) as { token: string }).token
  }

  beforeAll(async () => {
    database = await openPostgresDatabase('auth')
    pool = database.pool({ max: 2 })
    const store = { dialect: database.dialect, query: async (text: string, params?: readonly unknown[]) => ({ rows: (await pool.query(text, params as unknown[])).rows }) }
    served = await serveMcp(undefined, { existing: store, db: database.db, resources: [tickets, builds, notes, deploys], auth: { roles: labels, defaultRole: undefined, organizations: { create: 'admins' }, personalAccessTokens: { prefix: 'tst_' } }, admin: { roles } })
    // Ada owns Acme, Max is a member there whose role would read every organization if he held it globally
    for (const name of ['root', 'ada', 'max', 'gus', 'sam', 'cleo', 'tria', 'rex', 'dora', 'uma', 'vic']) await createUser(served.auth, { email: `${name}@example.com`, name, password })
    acme = (await createOrganization(served.auth, { name: 'Acme', slug: 'acme', owner: 'ada@example.com' })).organization.id
    globex = (await createOrganization(served.auth, { name: 'Globex', slug: 'globex', owner: 'gus@example.com' })).organization.id
    const initech = (await createOrganization(served.auth, { name: 'Initech', slug: 'initech', owner: 'gus@example.com' })).organization.id
    await pool.query(`update member set app_roles = '["reader"]'`)
    await addMember(served.auth, { organization: 'acme', email: 'max@example.com', role: 'admin', appRoles: ['support'] })
    // Uma reads builds in both her organizations, Vic only in Acme
    for (const [name, inGlobex] of [['uma', 'basic'], ['vic', 'shipper']] as const) {
      await addMember(served.auth, { organization: 'acme', email: `${name}@example.com`, appRoles: ['basic'] })
      await addMember(served.auth, { organization: 'globex', email: `${name}@example.com`, appRoles: [inGlobex] })
    }
    for (const [name, role] of Object.entries({ sam: 'support', cleo: 'clerk', tria: 'triage', dora: 'duty', rex: 'reader', root: 'admin' })) await setUserRole(served.auth, { email: `${name}@example.com`, role })
    await database.exec(`
      create extension if not exists pg_trgm;
      create table builds (id integer primary key, organization_id text not null, release text not null);
      create table tickets (id integer primary key, organization_id text, subject text not null, status text not null, minutes integer not null, opened_at timestamptz not null, build_id integer);
      create table deploys (id integer primary key, organization_id text not null, build_id integer not null);
      create index on deploys (organization_id); create index on deploys (build_id);
      create table notes (id integer primary key, organization_id text, ticket_id integer not null, body text not null);
      create index on tickets (organization_id); create index on tickets (subject); create index on tickets using gin (subject gin_trgm_ops); create index on tickets (status); create index on tickets (minutes); create index on tickets (opened_at); create index on tickets (build_id);
      create index on builds (organization_id); create index on builds (release); create index on notes (ticket_id); create index on notes (organization_id);
      insert into builds values (10, '${acme}', '1.0'), (30, '${globex}', '3.0');
      insert into deploys values (1, '${acme}', 10), (2, '${globex}', 30), (3, '${acme}', 30), (4, '${initech}', 30);
      insert into tickets values
        (1, '${acme}', 'acme printer', 'open', 5, '2026-01-01', 10), (2, '${acme}', 'acme login', 'closed', 10, '2026-01-02', null),
        (3, '${globex}', 'globex secret', 'open', 20, '2026-01-03', 30), (4, '${initech}', 'initech secret', 'closed', 40, '2026-01-04', null),
        (5, null, 'stray secret', 'open', 80, '2026-01-05', 30);
      insert into notes values (100, '${acme}', 1, 'acme note'), (300, '${globex}', 3, 'globex note'), (500, null, 5, 'stray note');`)
    for (const name of ['ada', 'max', 'dora', 'uma', 'vic']) tokens[name] = await signIn(name, acme)
    // A session starts in the organization the last one worked in, so the one in none comes first
    for (const name of ['root', 'rex', 'sam', 'cleo', 'tria']) {
      tokens[name] = await signIn(name)
      tokens[`${name} in acme`] = await signIn(name, acme)
    }
  })

  afterAll(async () => {
    await pool?.end()
    await database?.close()
  })

  const request = (who: string, path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
    served.request(`/api${path}`, { ...init, headers: { authorization: `Bearer ${tokens[who]}`, ...init.headers } })
  const read = async (who: string, path: string, init: Parameters<typeof request>[2] = {}) => {
    const response = await request(who, path, init)
    const text = await response.text()
    expect(response.status, text).toBe(200)
    return JSON.parse(text)
  }
  const status = async (who: string, path: string, init: Parameters<typeof request>[2] = {}) => (await request(who, path, init)).status
  const rows = async (who: string, query = '', name = 'tickets') => (await read(who, `/v1/${name}?order_by=id&page_size=100${query}`)).items as Row[]
  const ids = async (who: string, query = '', name = 'tickets') => (await rows(who, query, name)).map((row) => row.id)
  const filter = (text: string) => `&filter=${encodeURIComponent(text)}`

  // The rows of a series over all time, from the earliest one read
  const days = async (who: string) =>
    ((await read(who, '/v1/tickets:series?field=opened_at&range=all&granularity=day')).points as Array<{ count: number }>).reduce((sum, point) => sum + point.count, 0)

  // Every way a list-style read answers for tickets, as the ids or the number of rows it tells of.
  const tells = async (who: string) => ({
    listed: await ids(who),
    counted: (await read(who, '/v1/tickets?count=exact&page_size=1')).total_size,
    searched: ((await read(who, '/v1/tickets:search', { body: { filter: 'search("secret")', order_by: 'id' } })).items as Row[]).map((row) => row.id),
    sought: ((await read(who, '/v1/tickets:seek?position=0&order_by=id')).items as Row[]).map((row) => row.id),
    organizations: ((await read(who, '/v1/tickets:facets?field=organization_id')).facets as Array<{ value: string | null }>).map((facet) => facet.value).sort(),
    series: await days(who),
    most: (await read(who, '/v1/tickets:histogram?field=minutes&buckets=1')).max,
    stray: await ids(who, filter('isNull(organization_id)')),
    linked: await ids(who, filter('related(build_id, builds.id)')),
  })
  const acmeAlone = () => ({ listed: ofAcme, counted: 2, searched: [], sought: ofAcme, organizations: [acme], series: 2, most: 10, stray: [], linked: [1] })
  const others = [...ofGlobex, 4, ofNone]

  it('keeps everyone but a holder to their own organization: a member, its owner, a superuser and a role held as a member', async () => {
    for (const who of ['ada', 'max', 'root in acme', 'rex in acme']) {
      expect(await tells(who), who).toEqual(acmeAlone())
      for (const id of others) {
        expect(await status(who, `/v1/tickets/${id}`), `${who} ${id}`).toBe(404)
        expect(await ids(who, filter(`id = ${id}`))).toEqual([])
      }
      expect((await rows(who)).map((row) => [row.release, row.latest_note])).toEqual([['1.0', 'acme note'], [null, null]])
      expect(await ids(who, filter('release = "3.0"'))).toEqual([])
      expect(await ids(who, '', 'notes')).toEqual([100])
    }
  })

  it('refuses a global role that reads everything but does not name the grant, when no organization is open', async () => {
    for (const path of ['', '/5', '/1', ':facets?field=organization_id', '?count=exact']) expect(await status('rex', `/v1/tickets${path}`), path).toBe(403)
    expect(await status('rex', '/v1/tickets:search', { body: { filter: 'search("secret")' } })).toBe(403)
    // A superuser starts in an organization of their own, which holds none of these
    expect(await ids('root')).toEqual([])
    expect(await status('root', '/v1/tickets/5')).toBe(404)
  })

  it('reads every organization and the records of none for a global role that names it, with one open or without', async () => {
    const all = { listed: everyTicket, counted: 5, searched: [3, 4, 5], sought: everyTicket, organizations: [], series: 5, most: 80, stray: [ofNone], linked: [1, 3, ofNone] }
    for (const who of ['sam', 'sam in acme']) {
      const told = await tells(who)
      expect({ ...told, organizations: [] }, who).toEqual(all)
      expect(told.organizations).toHaveLength(4)
      expect((await rows(who)).map((row) => row.release)).toEqual(['1.0', null, '3.0', null, '3.0'])
      expect((await rows(who)).map((row) => row.latest_note)).toEqual(['acme note', null, 'globex note', null, 'stray note'])
      expect(await ids(who, filter('release = "3.0"'))).toEqual([3, ofNone])
      expect((await rows(who)).map((row) => row.build_id)).toEqual([10, null, 30, null, 30])
      expect(await ids(who, '', 'notes')).toEqual([100, 300, 500])
    }
  })

  it('opens a record of no organization, read-only, and another organization\'s only in it', async () => {
    for (const who of ['sam', 'sam in acme']) {
      const stray = await read(who, '/v1/tickets/5')
      expect(stray).toMatchObject({ id: ofNone, organization_id: null, latest_note: 'stray note' })
      expect(await status(who, '/v1/tickets/3')).toBe(404)
    }
    expect((await read('sam in acme', '/v1/tickets/1')).subject).toBe('acme printer')
  })

  it('never widens a write, whatever the role may write in its own organization', async () => {
    const json = (method: string, body?: unknown) => ({ method, ...(body !== undefined && { body }), headers: { 'if-match': '*' } })
    for (const who of ['sam', 'sam in acme']) {
      const refused = who === 'sam' ? 403 : 404
      for (const id of others) {
        expect(await status(who, `/v1/tickets/${id}`, json('PATCH', { subject: 'taken' })), `${who} ${id}`).toBe(refused)
        expect(await status(who, `/v1/tickets/${id}`, json('DELETE')), `${who} ${id}`).toBe(refused)
      }
      const listed = await rows(who)
      const may = Object.fromEntries(listed.map((row) => [row.id, row.permissions]))
      for (const id of others) expect(may[id]).toMatchObject({ update: false, delete: false })
    }
    expect(await status('sam', '/v1/tickets', { body: { id: 50, subject: 'new', status: 'open', minutes: 1, opened_at: '2026-01-01T00:00:00Z' } })).toBe(403)
    expect(await status('sam in acme', '/v1/tickets', { body: { id: 50, organization_id: globex, subject: 'new', status: 'open', minutes: 1, opened_at: '2026-01-01T00:00:00Z' } })).toBe(400)
    expect((await rows('sam in acme'))[0]!.permissions).toMatchObject({ update: true })
    const { rows: stored } = await pool.query('select id, subject from tickets order by id')
    expect(stored.map((row: { subject: string }) => row.subject)).toEqual(['acme printer', 'acme login', 'globex secret', 'initech secret', 'stray secret'])
  })

  it('leaves a lookup field empty where the reader may not read the linked record', async () => {
    expect((await rows('cleo')).map((row) => row.release)).toEqual([undefined, undefined, undefined, undefined, undefined])
    const inAcme = await rows('cleo in acme')
    expect(inAcme.map((row) => [row.id, row.release, row.latest_note])).toEqual([[1, '1.0', 'acme note'], [2, null, null], [3, null, null], [4, null, null], [5, null, null]])
    // Neither a filter, an order nor a filter through the linked resource tells what is there
    expect(await ids('cleo in acme', filter('release = "3.0"'))).toEqual([])
    expect(await ids('cleo in acme', filter('isNull(release) AND id = 3'))).toEqual([3])
    expect(await ids('cleo in acme', filter('related(build_id, builds.id, (release = "3.0"))'))).toEqual([])
    expect(await ids('cleo in acme', '', 'builds')).toEqual([10])
    expect(await status('cleo', '/v1/builds')).toBe(403)
  })

  it('tells no key of a linked record the reader may not read, in what a list shows, filters, orders or counts', async () => {
    // Cleo reads builds in Acme alone, and none at all with no organization open; Dora reads none anywhere
    const shown = async (who: string) => Object.fromEntries((await rows(who)).map((row) => [row.id, row.build_id]))
    expect(await shown('cleo')).toEqual({ 1: null, 2: null, 3: null, 4: null, 5: null })
    expect(await shown('cleo in acme')).toEqual({ 1: 10, 2: null, 3: null, 4: null, 5: null })
    expect(await shown('dora')).toEqual({ 1: 10, 2: null, 3: null, 5: null })
    for (const who of ['cleo in acme', 'dora']) {
      expect(await ids(who, filter('build_id = 10')), who).toEqual([1])
      for (const probe of ['build_id = 30', 'in(build_id, 30, 31)', 'build_id != 10', 'NOT build_id = 10', 'NOT (NOT build_id = 30)']) expect(await ids(who, filter(probe)), `${who} ${probe}`).toEqual([])
      // A row that links to a hidden record is listed as one that links to none is
      const [unlike, empty] = [await ids(who, filter('NOT build_id = 30')), await ids(who, filter('isNull(build_id)'))]
      expect(unlike, who).toEqual([1])
      expect(empty, who).toEqual(who === 'dora' ? [2, 3, 5] : [2, 3, 4, 5])
      const counted = (await read(who, '/v1/tickets:facets?field=build_id')).facets as Array<{ value: number | null }>
      expect(counted.map((facet) => facet.value).filter((value) => value !== null), who).toEqual([10])
    }
    expect((await read('cleo', '/v1/tickets/5')).build_id).toBeNull()
    expect((await read('sam', '/v1/tickets/5')).build_id).toBe(30)
  })

  it("keeps to the grant's fields and filter", async () => {
    const seen = await rows('tria')
    expect(seen.map((row) => row.id)).toEqual([1, 3, 5])
    expect(Object.keys(seen[0]!).sort()).toEqual(['etag', 'id', 'organization_id', 'permissions', 'status', 'subject'])
    expect(await ids('tria in acme')).toEqual([1, 3, 5])
    expect((await read('tria', '/v1/tickets?count=exact')).total_size).toBe(3)
    expect(await status('tria', `/v1/tickets?${filter('minutes = 80')}`)).toBe(400)
  })

  it("reads the organization that is open with all the role reads there, and the others within the grant's filter", async () => {
    expect(await ids('dora')).toEqual([1, 2, 3, 5])
    expect((await rows('dora')).map((row) => (row.permissions as { update: boolean }).update)).toEqual([true, true, false, false])
    expect(await ids('dora', filter('status = "closed"'))).toEqual([2])
    expect(await days('dora')).toBe(4)
    expect(await status('dora', '/v1/tickets/5')).toBe(200)
  })

  it("shows a member's lookups in each of their organizations with their role there", async () => {
    const seen = async (who: string, query?: string) => (await rows(who, query, 'deploys')).map((row) => [row.id, row.release])
    // A deploy of Acme that links to a build of Globex shows it only to who reads builds there
    expect(await seen('uma')).toEqual([[1, '1.0'], [2, '3.0'], [3, '3.0']])
    expect(await seen('vic')).toEqual([[1, '1.0'], [2, null], [3, null]])
    expect(await seen('vic', filter('release = "3.0"'))).toEqual([])
    expect(await seen('uma', filter('release = "3.0"'))).toEqual([[2, '3.0'], [3, '3.0']])
  })

  it('describes the reach in /meta to a holder alone', async () => {
    const model = async (who: string) => {
      const meta = await read(who, '/meta')
      return { ...(meta.resources as ResourceModel[]).find((entry) => entry.name === 'tickets')!, may: meta.permissions?.tickets }
    }
    expect((await model('sam')).tenantAcross).toBe('all')
    expect(Object.values((await model('sam')).fields).every((field) => field.readOnly)).toBe(true)
    expect((await model('sam in acme')).tenantAcross).toBe('all')
    for (const who of ['ada', 'max', 'root in acme', 'root']) expect((await model(who)).tenantAcross, who).toBeUndefined()
  })

  it('reads one organization for an AI client, whoever connects it', async () => {
    const list = async (name: string) => {
      const cookie = await served.signIn(`${name}@example.com`)
      expect((await served.request('/api/auth/organization/switch', { cookie, body: { organizationId: acme } })).status).toBe(200)
      const { tokens: granted } = await served.grant(`${name}@example.com`, cookie)
      const response = await served.request('/api/mcp', {
        body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_records', arguments: { resource: 'tickets' } } },
        headers: { host: 'localhost:5173', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25', authorization: `Bearer ${granted.access_token}` },
      })
      return response.text()
    }
    for (const name of ['ada', 'max', 'sam']) {
      const answer = await list(name)
      expect(answer, name).toContain('acme printer')
      expect(answer, name).not.toContain('secret')
    }
  })

  it('reads one organization with a personal access token, which belongs to one', async () => {
    const cookie = await served.signIn('sam@example.com')
    expect((await served.request('/api/auth/organization/switch', { cookie, body: { organizationId: acme } })).status).toBe(200)
    const made = await served.request('/api/auth/account/personal-access-tokens/create', { cookie, body: { name: 'Nightly report' } })
    tokens['sam by token'] = ((await made.json()) as { token: string }).token
    expect(await tells('sam by token')).toEqual(acmeAlone())
    expect(await status('sam by token', '/v1/tickets/5')).toBe(404)
  })

  it('ends with the global role', async () => {
    await setUserRole(served.auth, { email: 'sam@example.com', role: 'basic' })
    // Asked of the store on each request, so it does not wait for the token to be refused
    expect([401, 403]).toContain(await status('sam', '/v1/tickets'))
    tokens.sam = await signIn('sam', acme)
    expect(await ids('sam')).toEqual(ofAcme)
  })
})
