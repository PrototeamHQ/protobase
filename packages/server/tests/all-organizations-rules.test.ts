import { Kysely } from 'kysely'
import { tmpdir } from 'node:os'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import { openSnapshotDb } from '../../../test-support/sql-snapshot'
import { signTestToken, testAuthenticator } from '../../../test-support/server'
import { createAdmin } from '../src/create-admin'
import { localFiles } from '../src/files/local-files'
import { captureSchemaSql, commentsSchemaSql, jobsSchemaSql } from '../src/internal/migrations'
import type { Authenticator } from '../src/types'

// A role that reads every organization, `<resource>.read.all_organizations`, on resources whose own rules decide too:
// what they refuse stays refused, what they open of no organization comes beside it, and no key of a linked record the
// reader may not read shows through a lookup.
const apps = resource('apps').table('apps').fields({ id: f.integer().filterable().sortable(), organization_id: f.integer(), name: f.text() }).primaryKey((r) => r.id).tenant((r) => r.organization_id)
const topics = resource('topics').table('topics').fields({ id: f.integer().filterable(), name: f.text() }).primaryKey((r) => r.id)
const cases = resource('cases')
  .table('cases')
  .fields({
    id: f.integer().filterable().sortable(),
    organization_id: f.integer().optional().filterable(),
    kind: f.enum(['notice', 'request']).filterable(),
    app_id: f.relation('apps').optional().filterable(),
    topic_id: f.relation('topics').optional().filterable(),
    board_id: f.relation('boards').optional().filterable(),
    app_name: f.text().lookup({ via: 'app_id', field: 'name' }),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .access({ readWithoutOrganization: () => 'kind = "notice"' })
  .history()
  .actionCapabilities({ assign: 'Assign' })
// Lookups of a field that holds another record's key: the one record there is, and one picked of many
const notes = resource('notes')
  .table('notes')
  .fields({ id: f.integer().filterable().sortable(), organization_id: f.integer().optional(), case_id: f.relation('cases').filterable(), case_app: f.relation('apps').lookup({ via: 'case_id', field: 'app_id' }).filterable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
const boards = resource('boards')
  .table('boards')
  .fields({ id: f.integer().filterable().sortable(), organization_id: f.integer().optional(), newest_app: f.relation('apps').lookup({ from: 'cases', via: 'board_id', field: 'app_id', sort: ['id desc'] }) })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
const links = resource('links').table('links').fields({ id: f.integer().sortable(), app_id: f.relation('apps') }).primaryKey((r) => r.id)
const shots = resource('shots')
  .table('shots')
  .fields({ id: f.integer().filterable().sortable(), organization_id: f.integer(), case_id: f.relation('cases').filterable(), photo: f.file().accept(['image/*']) })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
// Anyone lists them, and opens one only while they work in an organization
const memos = resource('memos')
  .table('memos')
  .fields({ id: f.integer().sortable(), organization_id: f.integer().optional(), body: f.text() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .access({ read: (ctx) => ctx.organization !== undefined, list: () => true })
  .history()
  .comments()
// The same table, opened by a role someone holds in one organization, and by the rule for the records of none
const bulletins = resource('bulletins')
  .table('memos')
  .fields({ id: f.integer().sortable(), organization_id: f.integer().optional(), body: f.text() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .access({ read: (ctx) => ctx.user?.roles?.includes('local') ?? false, list: () => true, readWithoutOrganization: () => true })

const everywhere = ['cases', 'notes', 'boards', 'memos', 'bulletins'].map((name) => `${name}.read.all_organizations` as const)
const roles = defineRoles({
  lead: [...everywhere, 'apps.read.all_organizations', 'topics.read'],
  // Reads apps in the organization that is open alone
  clerk: [...everywhere, 'apps.read', 'topics.read', 'links.read', 'shots.read'],
  duty: ['cases.read', { 'cases.read.all_organizations': { filter: 'kind = "request"' } }, 'apps.read.all_organizations', 'topics.read'],
  curator: [{ 'cases.read.all_organizations': { filter: 'related(topic_id, topics.id, (name = "Billing"))' } }, 'topics.read'],
  // Reads one app of all there are
  partner: ['cases.read.all_organizations', { 'apps.read.all_organizations': { filter: 'name = "Secret"' } }],
  mover: ['cases.read.all_organizations', cases.actionCapability('assign')],
  // Reads less of another organization's cases than of its own
  auditor: ['cases.read', { 'cases.read.all_organizations': { fields: ['organization_id', 'kind'] } }, 'apps.read', 'topics.read'],
  customer: ['cases.read', 'apps.read', 'topics.read'],
  local: [],
})

// Every role but `local` is held globally
const authenticate: Authenticator = async (request) => {
  const session = await testAuthenticator(request)
  return { ...session, ...(session.tenant !== undefined && { organization: { id: session.tenant } }), globalRoles: async () => session.user.roles.filter((role) => role !== 'local') }
}

let db: Kysely<any>
let app: ReturnType<typeof createAdmin>
beforeAll(async () => {
  const pg = await openSnapshotDb('empty')
  await pg.exec(`
    create table apps (id integer primary key, organization_id integer not null, name text not null);
    create table topics (id integer primary key, name text not null);
    create table boards (id integer primary key, organization_id integer);
    create table cases (id integer primary key, organization_id integer, kind text not null, app_id integer, topic_id integer, board_id integer);
    create table notes (id integer primary key, organization_id integer, case_id integer not null);
    create table links (id integer primary key, app_id integer not null);
    create table shots (id integer primary key, organization_id integer not null, case_id integer not null, photo text not null);
    create table memos (id integer primary key, organization_id integer, body text not null);
    create index on cases (organization_id); create index on cases (kind); create index on cases (app_id); create index on cases (topic_id); create index on cases (board_id);
    create index on notes (case_id); create index on shots (case_id);`)
  for (const sql of [jobsSchemaSql(), captureSchemaSql([memos.toModel(), cases.toModel()]), commentsSchemaSql()]) await pg.exec(sql)
  await pg.exec(`
    insert into apps values (10, 1, 'Shop'), (20, 2, 'Secret');
    insert into topics values (1, 'Billing'), (2, 'Login');
    insert into boards values (1, 1), (2, 2), (3, null);
    insert into cases values (1, 1, 'request', 10, 1, 1), (2, 2, 'request', 20, 2, 2), (3, null, 'notice', 20, 1, 3), (4, null, 'request', null, null, null);
    insert into notes values (1, 1, 1), (2, 2, 2), (3, null, 3);
    insert into links values (1, 20);
    insert into shots values (1, 1, 1, 'local:shots/1.jpg');
    insert into memos values (1, 1, 'ours'), (2, null, 'of none');
    insert into changes.history (resource, record_key, tenant_id, operation, before, after, changed, transaction, at) values ('memos', '2', null, 'create', null, '{"id": 2, "body": "of none"}', '["body"]', 1, '2026-01-01'),
      ('cases', '3', null, 'create', null, '{"id": 3, "kind": "notice", "topic_id": 1}', '["kind", "topic_id"]', 2, '2026-01-01');
    insert into comments.comments (resource, record_key, tenant_id, author_id, body, mentions, created_at) values ('memos', '2', null, 'u1', 'Seen it', '[]', '2026-01-01');`)
  db = new Kysely({ dialect: pg.dialect })
  const commentUsers = { names: async () => ({}), search: async () => [], roles: async () => [], email: async () => undefined }
  app = createAdmin({ resources: [apps, topics, cases, notes, boards, links, shots, memos, bulletins], db, authenticate, commentUsers, files: { providers: { local: localFiles({ dir: tmpdir() }) }, secret: 'shots-test-secret' }, options: { roles } })
})
afterAll(async () => { await db.destroy() })

const get = async (who: string, path: string, tenant?: number) => {
  const response = await app.request(`/api/v1/${path}`, { headers: { authorization: `Bearer ${signTestToken({ roles: who.split('+'), ...(tenant && { tenant }) })}` } })
  return { status: response.status, body: await response.json() }
}
type Row = Record<string, unknown> & { id: number }
const rows = async (who: string, name: string, tenant?: number, filter?: string): Promise<Row[]> => {
  const { status, body } = await get(who, `${name}?order_by=id${filter ? `&filter=${encodeURIComponent(filter)}` : ''}`, tenant)
  expect(status, `${who} ${name} ${filter}: ${JSON.stringify(body)}`).toBe(200)
  return body.items
}
const ids = async (who: string, name: string, tenant?: number, filter?: string) => (await rows(who, name, tenant, filter)).map((row) => row.id)

describe("a resource's read rule", () => {
  it('keeps a record of no organization, its history and its comments from a role that reads every one', async () => {
    expect((await get('lead', 'memos/1', 1)).status).toBe(200)
    for (const path of ['memos/2', 'memos/2:history', 'memos/2:comments']) {
      expect((await get('lead', path, 1)).status, path).toBe(404)
      expect((await get('lead', path)).status, path).toBe(403)
    }
  })

  it('still opens what the rule for records of none names, when it refuses the global role alone', async () => {
    for (const tenant of [undefined, 1]) expect((await get('lead+local', 'bulletins/2', tenant)).body.body).toBe('of none')
    for (const tenant of [undefined, 1]) expect((await get('lead', 'bulletins/2', tenant)).status).toBe(403)
  })
})

describe('records of no organization opened by a rule, beside a role that reads every one', () => {
  const related = async (who: string, tenant?: number) => ({
    listed: await ids(who, 'cases', tenant),
    apps: await ids(who, 'cases', tenant, 'related(app_id, apps.id)'),
    shop: await ids(who, 'cases', tenant, 'related(app_id, apps.id, (id = 10))'),
    noApp: await ids(who, 'cases', tenant, 'NOT related(app_id, apps.id)'),
    topics: await ids(who, 'cases', tenant, 'related(topic_id, topics.id)'),
    noTopic: await ids(who, 'cases', tenant, 'NOT related(topic_id, topics.id)'),
  })
  const all = { listed: [1, 2, 3, 4], apps: [1, 2, 3], shop: [1], noApp: [4], topics: [1, 2, 3], noTopic: [4] }

  it('follows related() on the rows of every organization and of none, with one open or without', async () => {
    for (const who of ['lead', 'duty']) for (const tenant of [undefined, 1]) expect(await related(who, tenant), `${who} ${tenant}`).toEqual(all)
  })

  it('fills in lookups on all of them, with one open or without', async () => {
    for (const who of ['lead', 'duty']) for (const tenant of [undefined, 1]) expect((await rows(who, 'cases', tenant)).map((row) => row.app_name), `${who} ${tenant}`).toEqual(['Shop', 'Secret', 'Secret', null])
  })

  it('matches no record by the key of one the reader may not read', async () => {
    expect(await ids('clerk', 'cases', 1, 'related(app_id, apps.id)')).toEqual([1])
    expect(await ids('clerk', 'cases', 1, 'related(app_id, apps.id, (id = 20))')).toEqual([])
    expect((await get('clerk', `cases?filter=${encodeURIComponent('related(app_id, apps.id)')}`)).status).toBe(400)
  })

  it('keeps a term to the page its list has, a record whose key is hidden counted in it', async () => {
    expect((await rows('partner', 'cases')).map((row) => row.app_id)).toEqual([null, 20, 20, null])
    const page = (limit: number) => ids('partner', 'cases', undefined, `related(app_id, cases.app_id, (id > 0), "id", ${limit})`)
    expect(await page(1)).toEqual([])
    expect(await page(2)).toEqual([2, 3])
  })

  it('offers a picker none of them, with one open or without', async () => {
    for (const tenant of [undefined, 1]) {
      expect(await ids('mover', 'cases', tenant), String(tenant)).toEqual([1, 2, 3, 4])
      const offered = await get('mover', 'cases?order_by=id&can=assign', tenant)
      expect(offered.body.items?.map((row: Row) => row.id), JSON.stringify(offered.body)).toEqual([1, 2])
    }
    expect((await get('customer', 'cases?can=assign', 1)).body.items).toEqual([])
  })

  it('widens nothing for a member', async () => {
    expect(await related('customer', 1)).toEqual({ listed: [1, 3], apps: [1], shop: [1], noApp: [3], topics: [1, 3], noTopic: [] })
    expect(await ids('customer', 'cases')).toEqual([3])
    expect(await ids('customer', 'cases', undefined, 'related(topic_id, topics.id)')).toEqual([3])
    expect((await get('customer', `cases?filter=${encodeURIComponent('related(app_id, apps.id)')}`)).status).toBe(400)
  })

  it("follows related() in the grant's own filter", async () => {
    expect(await ids('curator', 'cases')).toEqual([1, 3])
    expect((await get('curator', 'cases?count=exact')).body.total_size).toBe(2)
  })
})

describe('a grant that reads fewer fields than the role does in its own organization', () => {
  const across = async (tenant?: number) => {
    const response = await app.request('/api/meta', { headers: { authorization: `Bearer ${signTestToken({ roles: ['auditor'], ...(tenant && { tenant }) })}` } })
    const { resources } = (await response.json()) as { resources: Array<{ name: string; tenantAcross?: string }> }
    return resources.find(({ name }) => name === 'cases')!.tenantAcross
  }

  it('lists every organization with those fields while none is open, and the open one alone otherwise, as /meta tells', async () => {
    const seen = await rows('auditor', 'cases')
    expect(seen.map((row) => row.id)).toEqual([1, 2, 3, 4])
    expect(Object.keys(seen[0]!).sort()).toEqual(['etag', 'id', 'kind', 'organization_id', 'permissions'])
    expect(await across()).toBe('all')
    expect(await ids('auditor', 'cases', 1)).toEqual([1, 3])
    expect(await across(1)).toBeUndefined()
  })

  it('opens a record of none with those fields alone, unless the rule opens it', async () => {
    expect(Object.keys((await get('auditor', 'cases/4', 1)).body).sort()).toEqual(['etag', 'id', 'kind', 'organization_id', 'permissions'])
    for (const tenant of [undefined, 1]) expect((await get('auditor', 'cases/4?fields=kind,app_id', tenant)).status).toBe(400)
  })

  it('opens a record of none that the rule opens as the list beside it shows it, with its history', async () => {
    const [listed, opened] = [(await rows('auditor', 'cases', 1)).find((row) => row.id === 3), (await get('auditor', 'cases/3', 1)).body]
    expect(opened).toMatchObject({ kind: 'notice', topic_id: 1 })
    expect(Object.keys(opened).sort()).toEqual(Object.keys(listed!).sort())
    expect(opened).toEqual((await get('customer', 'cases/3', 1)).body)
    expect((await get('auditor', 'cases/3?fields=kind,topic_id', 1)).body).toMatchObject({ kind: 'notice', topic_id: 1 })
    expect((await get('auditor', 'cases/3:history', 1)).body.items[0].after).toEqual({ id: 3, kind: 'notice', topic_id: 1 })
    // With none open the list shows the fields of the grant, and so does the record
    expect((await get('auditor', 'cases/3')).body).not.toHaveProperty('topic_id')
    // A role that reads as much everywhere reads it with what its lookups show there
    expect((await get('lead', 'cases/3', 1)).body.app_name).toBe('Secret')
  })
})

describe('with no organization open', () => {
  it('a list brings no labels or photos of a resource read in one organization alone, and is not refused for them', async () => {
    expect((await get('clerk', 'links?labels=app_id.name')).body).toMatchObject({ items: [{ id: 1 }], labels: { app_id: {} } })
    expect((await get('clerk', 'links?labels=app_id.name', 2)).body.labels).toEqual({ app_id: { 20: 'Secret' } })
    const listed = await get('clerk', 'cases?order_by=id&photos=shots.case_id.photo')
    expect(listed.status, JSON.stringify(listed.body)).toBe(200)
    expect(JSON.stringify(listed.body)).not.toContain('shots/1.jpg')
  })
})

describe('a lookup of a field that holds the key of a record the reader may not read', () => {
  const shown = async (who: string, name: string, field: string, tenant?: number) => (await rows(who, name, tenant)).map((row) => row[field])

  it('is empty, for the one record there is and for one picked of many', async () => {
    for (const [name, field] of [['notes', 'case_app'], ['boards', 'newest_app']] as const) {
      for (const tenant of [undefined, 1]) expect(await shown('lead', name, field, tenant), `lead ${name}`).toEqual([10, 20, 20])
      expect(await shown('clerk', name, field, 1), name).toEqual([10, null, null])
      expect(await shown('clerk', name, field), name).toEqual([null, null, null])
      expect((await get('clerk', `${name}/3`)).body[field], name).toBeNull()
      expect((await get('lead', `${name}/3`)).body[field], name).toBe(20)
    }
  })

  it('tells nothing of it by a filter or a count, as one that is empty', async () => {
    expect(await ids('lead', 'notes', 1, 'case_app = 20')).toEqual([2, 3])
    expect(await ids('clerk', 'notes', 1, 'case_app = 20')).toEqual([])
    expect(await ids('clerk', 'notes', 1, 'isNull(case_app)')).toEqual([2, 3])
    expect(await ids('clerk', 'notes', undefined, 'isNull(case_app)')).toEqual([1, 2, 3])
    for (const key of [20, 21]) expect(await ids('clerk', 'notes', 1, `NOT case_app = ${key}`), String(key)).toEqual([1, 2, 3])
    const { facets } = (await get('clerk', 'notes:facets?field=case_app', 1)).body
    expect(facets.map((facet: { value: number | null }) => facet.value).sort()).toEqual([10, null])
  })
})
