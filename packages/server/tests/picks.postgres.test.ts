import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineRoles, f, resource } from '@protobase/schema'
import { addMember, createOrganization } from '../src/better-auth/organizations/host'
import { createUser, setUserRole } from '../src/better-auth/users'
import { defineFunction } from '../src/functions/define-function'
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
  .fields({ id: f.integer().readOnly().dbDefault().filterable().sortable(), organization_id: f.text().filterable(), title: f.text(), app_id: f.relation('apps').picks({ can: 'deploy' }).optional().filterable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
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
const roles = defineRoles<'apps' | 'copies' | 'cases'>({
  builder: ['apps.read', 'apps.create', deploy, 'copies.*'],
  // Changes only the apps its filter finds
  tester: ['apps.read', { 'apps.update': { filter: 'name = "acme beta"' } }, 'copies.*'],
  editor: ['apps.read', 'apps.update'],
  billing: ['apps.read', 'copies.*', 'cases.read'],
  staff: ['apps.read.all_organizations', deploy, 'cases.read.all_organizations', cases.actionCapability('assign')],
  auditor: ['apps.read.all_organizations'],
})
const labels = { builder: 'Builder', tester: 'Tester', editor: 'Editor', billing: 'Billing', staff: 'Staff', auditor: 'Auditor' }

type Answer = { status: number; body: { items: Array<{ id: number }>; app_id?: unknown; type?: string; errors?: Array<{ field: string; message: string }> } }

const [ofAcme, betaOfAcme, ofGlobex, ofInitech, ofNone, unknown] = [1, 2, 3, 4, 5, 99]

describe.skipIf(!(await postgresTemplateReady('auth')))('picking by role', () => {
  let database: PostgresDatabase
  let pool: pg.Pool
  let served: Awaited<ReturnType<typeof serveMcp>>
  const tokens: Record<string, string> = {}

  const signIn = async (name: string, organization?: string) => {
    const cookie = await served.signIn(`${name}@example.com`)
    if (organization) expect((await served.request('/api/auth/organization/switch', { cookie, body: { organizationId: organization } })).status).toBe(200)
    return ((await (await served.request('/api/auth/token', { cookie })).json()) as { token: string }).token
  }

  beforeAll(async () => {
    database = await openPostgresDatabase('auth')
    pool = database.pool({ max: 2 })
    const store = { dialect: database.dialect, query: async (text: string, params?: readonly unknown[]) => ({ rows: (await pool.query(text, params as unknown[])).rows }) }
    served = await serveMcp(undefined, { existing: store, db: database.db, resources: [apps, copies, cases], functions, auth: { roles: labels, defaultRole: undefined, organizations: { create: 'admins' }, personalAccessTokens: { prefix: 'tst_' } }, admin: { roles } })
    for (const name of ['ada', 'gus', 'max', 'tess', 'sam', 'sue', 'aud']) await createUser(served.auth, { email: `${name}@example.com`, name, password })
    const organization = async (slug: string, owner: string) => (await createOrganization(served.auth, { name: slug, slug, owner: `${owner}@example.com` })).organization.id
    const [acme, globex, initech] = [await organization('acme', 'ada'), await organization('globex', 'gus'), await organization('initech', 'gus')]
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
    await database.exec(`
      create extension if not exists pg_trgm;
      create table apps (id integer primary key, organization_id text, name text not null);
      create index on apps (organization_id); create index on apps (name); create index on apps using gin (name gin_trgm_ops);
      create table copies (id integer primary key generated by default as identity (start with 100), organization_id text not null, title text not null, app_id integer);
      create index on copies (organization_id); create index on copies (app_id);
      create table cases (id integer primary key, organization_id text, kind text not null);
      create index on cases (organization_id); create index on cases (kind);
      insert into apps values (${ofAcme}, '${acme}', 'acme shop'), (${betaOfAcme}, '${acme}', 'acme beta'), (${ofGlobex}, '${globex}', 'globex shop'), (${ofInitech}, '${initech}', 'initech shop'), (${ofNone}, null, 'stray shop');
      insert into copies values (1, '${acme}', 'of globex', ${ofGlobex}), (2, '${acme}', 'of acme', ${ofAcme});
      insert into cases values (1, '${acme}', 'request'), (2, '${globex}', 'request'), (3, null, 'notice'), (4, null, 'request');`)
    tokens.max = await signIn('max', acme)
    tokens['max in globex'] = await signIn('max', globex)
    tokens.tess = await signIn('tess', acme)
    for (const name of ['sam', 'aud']) tokens[name] = await signIn(name)
    tokens.sue = await signIn('sue', acme)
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
    expect((await call('max', { others: [{ id: ofAcme }] })).status).toBe(400)
    expect(made).toHaveLength(2)
  })
})
