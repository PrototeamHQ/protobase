import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineRoles, f, resource } from '@protobase/schema'
import { addMember, createOrganization } from '../src/better-auth/organizations/host'
import { createUser, setUserRole } from '../src/better-auth/users'
import { createAdmin } from '../src/create-admin'
import { defineFunction } from '../src/functions/define-function'
import type { Authenticator } from '../src/types'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../../test-support/postgres-database'
import { password, serveMcp } from './support/mcp-app'

// Picking by the reader's role in each organization, on real Postgres with the app's own sign-in: a list's `can`, a
// relation's `.picks()` and a function's `picks` take the same records, also from a request made by hand.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 })

const apps = resource('apps')
  .table('apps')
  .fields({ id: f.integer().filterable().sortable(), organization_id: f.text().optional().filterable(), name: f.text().filterable().sortable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id, { across: 'memberships' })
  .search((r) => [r.name])
  .actionCapabilities({ deploy: 'Deploy' })
const copies = resource('copies')
  .table('copies')
  .fields({ id: f.integer().readOnly().dbDefault().filterable().sortable(), organization_id: f.text().filterable(), title: f.text(), app_id: f.relation('apps').picks({ can: 'deploy' }).optional().filterable(), tool_id: f.relation('tools').picks({ can: 'use' }).optional(), mark: f.relation('marks').picks({ can: 'use' }).optional() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
// Keys of the other types, and an update rule that needs the record
const tools = resource('tools')
  .table('tools')
  .fields({ id: f.uuid().filterable().sortable(), organization_id: f.text().filterable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .access({ update: (_ctx, record) => record !== undefined && record.organization_id !== '' })
  .actionCapabilities({ use: 'Use' })
const marks = resource('marks')
  .table('marks')
  .fields({ id: f.text().filterable().sortable(), organization_id: f.text().filterable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .actionCapabilities({ use: 'Use' })
// Opens some of its records of no organization to everyone who reads it
const cases = resource('cases')
  .table('cases')
  .fields({ id: f.integer().filterable().sortable(), organization_id: f.text().optional().filterable(), kind: f.enum(['notice', 'request']).filterable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .access({ readWithoutOrganization: () => 'kind = "notice"' })
  .actionCapabilities({ assign: 'Assign' })

const picks = { resource: 'apps', can: 'deploy' }
const made: unknown[] = []
const functions = {
  'create-app': defineFunction({ roles: ['builder', 'staff'], body: z.object({ template: z.number().nullish(), others: z.array(z.unknown()).optional() }), picks: { template: picks, others: picks } }, (_request, { body }) => {
    made.push(body)
    return Response.json({ made: true })
  }),
}

const deploy = apps.actionCapability('deploy')
const roles = defineRoles<'apps' | 'copies' | 'cases' | 'tools' | 'marks'>({
  builder: ['apps.read', 'apps.create', deploy, 'copies.*', 'tools.read', 'tools.update', tools.actionCapability('use'), 'marks.read', marks.actionCapability('use')],
  // Changes only the apps its filter finds
  tester: ['apps.read', { 'apps.update': { filter: 'name = "acme beta"' } }, 'copies.*'],
  editor: ['apps.read', 'apps.update'],
  billing: ['apps.read', 'copies.*', 'cases.read'],
  staff: ['apps.read.all_organizations', deploy, 'cases.read.all_organizations', cases.actionCapability('assign')],
  auditor: ['apps.read.all_organizations'],
  clerk: ['cases.read', cases.actionCapability('assign')],
})
const labels = { builder: 'Builder', tester: 'Tester', editor: 'Editor', billing: 'Billing', staff: 'Staff', auditor: 'Auditor', clerk: 'Clerk' }

type Answer = { status: number; body: { items: Array<{ id: number }>; app_id?: unknown; type?: string; errors?: Array<{ field: string; message: string }> } }

const [ofAcme, betaOfAcme, ofGlobex, ofInitech, ofNone, unknown] = [1, 2, 3, 4, 5, 99]
const [toolOfAcme, toolOfGlobex] = ['0b5a4f0e-6f2a-4a3c-9d4e-1f2a3b4c5d6e', 'aa5a4f0e-6f2a-4a3c-9d4e-1f2a3b4c5d6e']

describe.skipIf(!(await postgresTemplateReady('auth')))('picking by role', () => {
  let database: PostgresDatabase
  let pool: pg.Pool
  let served: Awaited<ReturnType<typeof serveMcp>>
  let acme: string
  let globex: string
  const tokens: Record<string, string> = {}

  const signIn = async (name: string, organization?: string, role?: string) => {
    const cookie = await served.signIn(`${name}@example.com`)
    if (organization) expect((await served.request('/api/auth/organization/switch', { cookie, body: { organizationId: organization } })).status).toBe(200)
    if (role) expect((await served.request('/api/auth/role/switch', { cookie, body: { role } })).status).toBe(200)
    return ((await (await served.request('/api/auth/token', { cookie })).json()) as { token: string }).token
  }

  beforeAll(async () => {
    database = await openPostgresDatabase('auth')
    pool = database.pool({ max: 2 })
    const store = { dialect: database.dialect, query: async (text: string, params?: readonly unknown[]) => ({ rows: (await pool.query(text, params as unknown[])).rows }) }
    served = await serveMcp(undefined, { existing: store, db: database.db, resources: [apps, copies, cases, tools, marks], functions, auth: { roles: labels, defaultRole: undefined, organizations: { create: 'admins' }, personalAccessTokens: { prefix: 'tst_' } }, admin: { roles } })
    for (const name of ['ada', 'gus', 'max', 'tess', 'sam', 'sue', 'aud', 'cleo', 'ivy']) await createUser(served.auth, { email: `${name}@example.com`, name, password })
    const organization = async (slug: string, owner: string) => (await createOrganization(served.auth, { name: slug, slug, owner: `${owner}@example.com` })).organization.id
    let initech: string
    ;[acme, globex, initech] = [await organization('acme', 'ada'), await organization('globex', 'gus'), await organization('initech', 'gus')]
    // Max builds in Acme and only pays in Globex, and is no member of Initech
    await addMember(served.auth, { organization: 'acme', email: 'max@example.com', appRoles: ['builder'] })
    await addMember(served.auth, { organization: 'globex', email: 'max@example.com', appRoles: ['billing'] })
    await addMember(served.auth, { organization: 'acme', email: 'tess@example.com', appRoles: ['tester'] })
    await addMember(served.auth, { organization: 'globex', email: 'tess@example.com', appRoles: ['editor'] })
    // Sam and Sue are staff; only Sue has an organization open
    await setUserRole(served.auth, { email: 'sam@example.com', role: 'staff' })
    await addMember(served.auth, { organization: 'acme', email: 'sue@example.com', appRoles: ['staff'] })
    await setUserRole(served.auth, { email: 'sue@example.com', role: 'staff' })
    await setUserRole(served.auth, { email: 'aud@example.com', role: 'auditor' })
    await setUserRole(served.auth, { email: 'cleo@example.com', role: 'clerk' })
    // Ivy reads every organization, and builds in Acme alone
    await setUserRole(served.auth, { email: 'ivy@example.com', role: 'auditor' })
    await addMember(served.auth, { organization: 'acme', email: 'ivy@example.com', appRoles: ['builder'] })
    await database.exec(`
      create extension if not exists pg_trgm;
      create table apps (id integer primary key, organization_id text, name text not null);
      create index on apps (organization_id); create index on apps (name); create index on apps using gin (name gin_trgm_ops);
      create table copies (id integer primary key generated by default as identity (start with 100), organization_id text not null, title text not null, app_id integer, tool_id uuid, mark text);
      create index on copies (organization_id); create index on copies (app_id);
      create table tools (id uuid primary key, organization_id text not null); create index on tools (organization_id);
      create table marks (id text primary key, organization_id text not null); create index on marks (organization_id);
      create table cases (id integer primary key, organization_id text, kind text not null);
      create index on cases (organization_id); create index on cases (kind);
      insert into apps values (${ofAcme}, '${acme}', 'acme shop'), (${betaOfAcme}, '${acme}', 'acme beta'), (${ofGlobex}, '${globex}', 'globex shop'), (${ofInitech}, '${initech}', 'initech shop'), (${ofNone}, null, 'stray shop');
      insert into copies values (1, '${acme}', 'of globex', ${ofGlobex}), (2, '${acme}', 'of acme', ${ofAcme});
      insert into copies values (3, '${acme}', 'of a tool of globex', null, '${toolOfGlobex}');
      insert into tools values ('${toolOfAcme}', '${acme}'), ('${toolOfGlobex}', '${globex}');
      insert into marks values ('plain', '${acme}'), ('null', '${globex}');
      insert into cases values (1, '${acme}', 'request'), (2, '${globex}', 'request'), (3, null, 'notice'), (4, null, 'request');`)
    tokens.max = await signIn('max', acme)
    tokens['max in globex'] = await signIn('max', globex)
    tokens.tess = await signIn('tess', acme)
    for (const name of ['sam', 'aud', 'cleo']) tokens[name] = await signIn(name)
    tokens.sue = await signIn('sue', acme)
    tokens.ivy = await signIn('ivy', acme)
    tokens['ivy as builder'] = await signIn('ivy', acme, 'builder')
  })

  afterAll(async () => {
    await pool?.end()
    await database?.close()
  })

  const send = async (who: string, path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Answer> => {
    const response = await served.request(`/api${path}`, { ...init, headers: { authorization: `Bearer ${tokens[who]}`, ...init.headers } })
    return { status: response.status, body: await response.json() as Answer['body'] }
  }
  const offered = async (who: string, query = '&can=deploy') => {
    const { status, body } = await send(who, `/v1/apps?order_by=id${query}`)
    expect(status, JSON.stringify(body)).toBe(200)
    return body.items.map((app) => app.id)
  }
  const create = (who: string, app: unknown) => send(who, '/v1/copies', { body: { title: 'made', app_id: app } })
  const etagOf = async (who: string, id: number) => (await served.request(`/api/v1/copies/${id}`, { headers: { authorization: `Bearer ${tokens[who]}` } })).headers.get('etag')!
  const update = async (who: string, id: number, body: object) => send(who, `/v1/copies/${id}`, { method: 'PATCH', body, headers: { 'if-match': await etagOf(who, id) } })
  const invalidRecord = 'urn:protobase:problem:invalid-record'
  const refusal = (app: number, field = 'app_id') => ({ field, message: expect.stringContaining(`You can't pick ${app}:`) })

  it('offers the records of each organization the reader may do it on by their role there', async () => {
    expect(await offered('max', '')).toEqual([ofAcme, betaOfAcme, ofGlobex])
    expect(await offered('max')).toEqual([ofAcme, betaOfAcme])
    expect(await offered('max in globex')).toEqual([ofAcme, betaOfAcme])
    // A role that may do it on some of an organization's records offers those
    expect(await offered('tess', '&can=update')).toEqual([betaOfAcme, ofGlobex])
    expect(await offered('tess')).toEqual([])
    expect(await offered('max', '&can=update')).toEqual([])
  })

  it('offers the same through a search, a page at a position and a count', async () => {
    expect((await send('max', '/v1/apps:search', { body: { filter: 'search("shop")', order_by: 'id', can: 'deploy' } })).body.items.map((app) => app.id)).toEqual([ofAcme])
    expect((await send('max', '/v1/apps:seek?position=0&order_by=id&can=deploy')).body.items.map((app) => app.id)).toEqual([ofAcme, betaOfAcme])
    expect((await send('max', '/v1/apps?count=exact&can=deploy')).body).toMatchObject({ total_size: 2 })
  })

  it('offers a reader of every organization nothing by that alone, and never a record of none', async () => {
    expect(await offered('aud', '')).toEqual([ofAcme, betaOfAcme, ofGlobex, ofInitech, ofNone])
    expect(await offered('aud')).toEqual([])
    expect(await offered('sam')).toEqual([ofAcme, betaOfAcme, ofGlobex, ofInitech])
  })

  it('keeps what someone may do in one organization to it, beside a role that reads every one', async () => {
    // Ivy acts with one role at a time: as an auditor she reads every organization and may act in none
    expect(await offered('ivy', '')).toEqual([ofAcme, betaOfAcme, ofGlobex, ofInitech, ofNone])
    expect(await offered('ivy')).toEqual([])
    expect(await offered('ivy as builder')).toEqual([ofAcme, betaOfAcme])
    for (const app of [ofGlobex, ofInitech, ofNone]) expect((await create('ivy as builder', app)).status).toBe(400)
  })

  it('keeps it so for an app whose own sign-in gives a session several roles at once', async () => {
    const at = (organization: string, member: string, elsewhere: { tenant: string; roles: string[] }): Authenticator => async () => ({
      user: { id: 'ivy', roles: ['auditor', member] }, tenant: organization, organization: { id: organization },
      globalRoles: async () => ['auditor'], memberships: async () => [{ tenant: organization, roles: ['auditor', member] }, elsewhere],
    })
    const reader = (authenticate: Authenticator) => {
      const app = createAdmin({ resources: [apps, copies, cases, tools, marks], db: database.db, authenticate, options: { roles } })
      return {
        offered: async (query = '') => ((await (await app.request(`/api/v1/apps?order_by=id${query}`)).json()) as Answer['body']).items.map((row) => row.id),
        create: async (picked: number) => (await app.request('/api/v1/copies', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'made', app_id: picked }) })).status,
      }
    }
    for (const who of [reader(at(acme, 'builder', { tenant: globex, roles: ['editor'] })), reader(at(globex, 'editor', { tenant: acme, roles: ['builder'] }))]) {
      expect(await who.offered()).toEqual([ofAcme, betaOfAcme, ofGlobex, ofInitech, ofNone])
      expect(await who.offered('&can=deploy')).toEqual([ofAcme, betaOfAcme])
      expect(await who.offered('&can=update')).toEqual([ofGlobex])
    }
    const builder = reader(at(acme, 'builder', { tenant: globex, roles: ['editor'] }))
    expect(await builder.create(betaOfAcme)).toBe(201)
    for (const picked of [ofGlobex, ofInitech, ofNone]) expect(await builder.create(picked)).toBe(400)
  })

  it('offers none of the records of no organization that a rule opens, with one open or without', async () => {
    const listed = async (who: string, query = '') => {
      const { status, body } = await send(who, `/v1/cases?order_by=id${query}`)
      expect(status, `${who}: ${JSON.stringify(body)}`).toBe(200)
      return body.items.map((row) => row.id)
    }
    for (const who of ['sam', 'sue']) {
      expect(await listed(who), who).toEqual([1, 2, 3, 4])
      expect(await listed(who, '&can=assign'), who).toEqual([1, 2])
    }
    expect(await listed('max in globex')).toEqual([2, 3])
    expect(await listed('max in globex', '&can=assign')).toEqual([])
    // With none open, a role that may do it on its organization's records still offers none of these
    expect(await listed('cleo')).toEqual([3])
    expect(await listed('cleo', '&can=assign')).toEqual([])
  })

  it('offers none where the rule needs the record', async () => {
    const tool = async (can: string) => (await send('max', `/v1/tools?can=${can}`)).body.items.map((row) => row.id)
    expect(await tool('use')).toEqual([toolOfAcme])
    expect(await tool('update')).toEqual([])
  })

  it('refuses a can that names nothing a role is allowed on a record', async () => {
    for (const can of ['read', 'create', 'launch', '']) expect(await send('max', `/v1/apps?can=${can}`)).toMatchObject({ status: 400, body: { type: 'urn:protobase:problem:invalid-parameter' } })
  })

  it('refuses a create that picks a record outside it, in the same words for one there is none of', async () => {
    expect(await create('max', ofAcme)).toMatchObject({ status: 201, body: { app_id: ofAcme } })
    expect(await create('max', null)).toMatchObject({ status: 201, body: { app_id: null } })
    for (const app of [ofGlobex, ofInitech, ofNone, unknown]) expect(await create('max', app)).toMatchObject({ status: 400, body: { type: invalidRecord, errors: [refusal(app)] } })
    // The role that counts is the one in the picked record's organization, not in the one that is open
    expect((await create('max in globex', ofAcme)).status).toBe(201)
    expect((await create('max in globex', ofGlobex)).status).toBe(400)
  })

  it('refuses an update that picks another, and leaves a stored one that is no longer offered', async () => {
    expect((await update('max', 1, { title: 'renamed' })).status).toBe(200)
    expect((await update('max', 1, { title: 'again', app_id: ofGlobex })).status).toBe(200)
    expect(await update('max', 2, { app_id: ofGlobex })).toMatchObject({ status: 400, body: { type: invalidRecord, errors: [refusal(ofGlobex)] } })
    expect((await update('max', 2, { app_id: betaOfAcme })).status).toBe(200)
    expect((await update('max', 1, { app_id: null })).status).toBe(200)
  })

  it('takes a uuid in any case, for a picked record and a stored one', async () => {
    expect(await send('max', '/v1/copies', { body: { title: 'made', tool_id: toolOfAcme.toUpperCase() } })).toMatchObject({ status: 201, body: { tool_id: toolOfAcme } })
    expect((await send('max', '/v1/copies', { body: { title: 'made', tool_id: toolOfGlobex.toUpperCase() } })).status).toBe(400)
    expect((await update('max', 3, { tool_id: toolOfGlobex.toUpperCase() })).status).toBe(200)
  })

  it('tells a record with the key "null" from no record', async () => {
    expect(await update('max', 2, { mark: 'null' })).toMatchObject({ status: 400, body: { type: invalidRecord, errors: [{ field: 'mark' }] } })
    expect((await update('max', 2, { mark: 'plain' })).status).toBe(200)
  })

  it('refuses a batch that picks one, whole, and takes a record the batch itself made', async () => {
    const batch = (ops: object[]) => send('max', '/v1:batchWrite', { body: { ops } })
    const count = async () => (await pool.query('select count(*)::int as n from copies')).rows[0].n
    const before = await count()
    expect((await batch([{ op: 'create', resource: 'copies', data: { title: 'fine', app_id: ofAcme } }, { op: 'create', resource: 'copies', data: { title: 'not', app_id: ofGlobex } }])).status).toBe(400)
    expect((await batch([{ op: 'update', resource: 'copies', key: 2, etag: await etagOf('max', 2), data: { app_id: ofGlobex } }])).status).toBe(400)
    expect(await count()).toBe(before)
    expect((await batch([{ op: 'create', resource: 'apps', data: { id: 50, name: 'new' } }, { op: 'create', resource: 'copies', data: { title: 'of new', app_id: 50 } }])).status).toBe(200)
    await pool.query('delete from apps where id = 50')
  })

  it('refuses a function call that picks one, before its handler runs', async () => {
    const call = (who: string, body: object) => send(who, '/functions/create-app', { body })
    expect((await call('max', { template: ofAcme, others: [ofAcme, betaOfAcme] })).status).toBe(200)
    expect((await call('max', { template: null })).status).toBe(200)
    expect(made).toEqual([{ template: ofAcme, others: [ofAcme, betaOfAcme] }, { template: null }])
    for (const app of [ofGlobex, ofInitech, ofNone, unknown]) expect(await call('max', { template: app })).toMatchObject({ status: 400, body: { type: 'urn:protobase:problem:invalid-body', errors: [refusal(app, 'template')] } })
    expect(await call('max', { others: [ofAcme, ofGlobex] })).toMatchObject({ status: 400, body: { errors: [refusal(ofGlobex, 'others')] } })
    // What is no key is refused, also beside the key it would read the same as
    for (const other of [{ id: ofAcme }, [ofAcme]]) expect((await call('max', { others: [ofAcme, other] })).status, JSON.stringify(other)).toBe(400)
    expect(made).toHaveLength(2)
  })
})
