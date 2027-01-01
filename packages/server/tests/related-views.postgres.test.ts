import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Page, page, Stat, Table, type PlanRead } from '@protobase/layout'
import { defineRoles, f, resource, view } from '@protobase/schema'
import { createAdmin } from '@protobase/server'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../../test-support/postgres-database'
import { seqScansOf, watchStatements } from '../../../test-support/query-plans'
import { signTestToken, testAuthenticator } from '../../../test-support/server'
import type { Authenticator, Membership } from '../src/types'

// Filtered views of one resource through another's records, on real Postgres: the calls the reader takes part in, and
// the apps of every organization they are in that are no branch of an app they may read. The tables hold enough rows
// for the plans to show whether an index serves each side.

const organizations = resource('organizations').table('organizations').fields({ id: f.integer().readOnly().filterable() }).primaryKey((r) => r.id)

const calls = resource('calls')
  .table('calls')
  .fields({ id: f.integer().readOnly().filterable().sortable(), subject: f.text() })
  .primaryKey((r) => r.id)
const participants = resource('call_participants')
  .table('call_participants')
  .fields({ call_id: f.relation('calls').filterable(), user_id: f.text().filterable() })
  .primaryKey((r) => [r.call_id, r.user_id])

const mine = 'related(id, call_participants.call_id, (user_id = @user.id))'
const callsView = view<typeof calls>('calls')
  .nav({ recent: { filter: mine, orderBy: 'id desc' } })
  .list((r) => ({ columns: [r.id, r.subject], filter: mine }))

const apps = resource('apps')
  .table('apps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), organization_id: f.relation('organizations').filterable(), shared: f.boolean().filterable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id, { across: 'memberships' })
// Hidden unless the reader reads the parent app
const links = resource('app_links')
  .table('app_links')
  .fields({ id: f.integer().readOnly().filterable(), organization_id: f.relation('organizations'), app_id: f.relation('apps').filterable(), parent_id: f.relation('apps').filterable(), kind: f.enum(['branch', 'copy']).filterable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.parent_id, 'read')

const overview = 'NOT related(id, app_links.app_id, (kind = "branch"))'
const overviewPage = page('overview', Page({
  title: 'Overview',
  children: [Stat({ label: 'Apps', resource: 'apps', filter: overview }), Table({ resource: 'apps', filter: overview, sort: ['id'], columns: ['id', 'shared'], limit: 100 })],
}))

const roles = defineRoles<'organizations' | 'calls' | 'call_participants' | 'apps' | 'app_links' | 'teams' | 'boards' | 'pins'>({
  member: ['organizations.read', 'calls.read', 'call_participants.read', 'apps.read', 'app_links.read', 'boards.read', 'pins.read'],
  guest: [{ 'apps.read': { filter: 'shared = true' } }, 'app_links.read'],
  outsider: ['apps.read', 'calls.read'],
})

// Tenants that are uuids, which a membership may write in capitals
const teams = resource('teams').table('teams').fields({ id: f.uuid().readOnly().filterable() }).primaryKey((r) => r.id)
const boards = resource('boards')
  .table('boards')
  .fields({ id: f.integer().readOnly().filterable().sortable(), team_id: f.relation('teams').filterable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.team_id, { across: 'memberships' })
const pins = resource('pins')
  .table('pins')
  .fields({ id: f.integer().readOnly().filterable(), team_id: f.relation('teams'), board_id: f.relation('boards').filterable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.team_id)
const team = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-dddddddddddd`

const authenticate: Authenticator = async (request) => {
  const token = request.headers.get('authorization')!.split(' ')[1]!
  const { memberships } = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { memberships: Membership[] }
  return { ...(await testAuthenticator(request)), memberships: async () => memberships }
}

const as = (roles: string, others: Record<number, string> = {}) => ({
  authorization: `Bearer ${signTestToken({ sub: 'ann', roles: [roles], tenant: 1, memberships: [{ tenant: 1, roles: [roles] }, ...Object.entries(others).map(([tenant, role]) => ({ tenant: Number(tenant), roles: [role] }))] })}`,
})

const inTeams = (...tenants: string[]) => ({
  authorization: `Bearer ${signTestToken({ sub: 'ann', roles: ['member'], tenant: tenants[0]!, memberships: tenants.map((tenant) => ({ tenant, roles: ['member'] })) })}`,
})

describe.skipIf(!(await postgresTemplateReady('empty')))('views filtered through related records', () => {
  let database: PostgresDatabase
  let watched: ReturnType<typeof watchStatements>
  let app: Awaited<ReturnType<typeof createAdmin>>

  beforeAll(async () => {
    database = await openPostgresDatabase('empty')
    // Every organization n has apps n, n + 100, ...; app 101 is a branch of app 1, app 102 of app 2, and so on.
    await database.exec(`
      create table organizations (id integer primary key);
      create table calls (id integer primary key, subject text not null);
      create table call_participants (call_id integer not null, user_id text not null, primary key (call_id, user_id));
      create index on call_participants (user_id, call_id);
      create table apps (id integer primary key, organization_id integer not null, shared boolean not null);
      create index on apps (organization_id, id);
      create index on apps (shared);
      create table app_links (id integer primary key, organization_id integer not null, app_id integer not null, parent_id integer not null, kind text not null);
      create index on app_links (organization_id, kind, app_id);
      create index on app_links (parent_id);
      insert into organizations select generate_series(1, 100);
      insert into calls select n, 'call ' || n from generate_series(1, 20000) n;
      insert into call_participants select n, 'person ' || n % 4000 from generate_series(1, 20000) n;
      insert into call_participants values (7, 'ann'), (900, 'ann');
      insert into apps select n, 1 + (n - 1) % 100, n % 200 > 100 from generate_series(1, 20000) n;
      insert into app_links select n, 1 + (n - 1) % 100, n + 100, n, case when n <= 19700 then 'branch' else 'copy' end from generate_series(1, 19900) n;
      create table teams (id uuid primary key);
      create table boards (id integer primary key, team_id uuid not null);
      create index on boards (team_id, id);
      create table pins (id integer primary key, team_id uuid not null, board_id integer not null);
      create index on pins (team_id, board_id);
      insert into teams values ('${team(1)}'), ('${team(2)}');
      insert into boards values (1, '${team(1)}'), (2, '${team(1)}'), (3, '${team(2)}'), (4, '${team(2)}');
      insert into pins values (1, '${team(1)}', 1), (2, '${team(2)}', 3);
      analyze;`)
    watched = watchStatements(database)
    app = await createAdmin({ resources: [organizations, calls, participants, apps, links, teams, boards, pins], views: [callsView], pages: [overviewPage], db: new Kysely({ dialect: watched.dialect }), authenticate, options: { roles } })
  })
  afterAll(async () => { await database?.close() })

  const read = async (path: string, headers: Record<string, string>) => {
    const response = await app.request(`/api${path}`, { headers })
    expect(response.status).toBe(200)
    return response.json()
  }
  const ids = async (name: string, filter: string, headers: Record<string, string>) =>
    ((await read(`/v1/${name}?filter=${encodeURIComponent(filter)}&order_by=id&page_size=100`, headers)).items as Array<{ id: number }>).map((item) => item.id)
  /** The plans of the statements the last requests read `table` with. */
  const plans = async (table: string) => {
    const found = await watched.plansOf(table)
    expect(found.length).toBeGreaterThan(0)
    return found
  }

  it("opens a view and its sidebar records on the reader's own calls, by the index on who takes part", async () => {
    const { views } = await read('/meta', as('member')) as { views: unknown[] }
    expect(views).toMatchObject([{ resource: 'calls', list: { filter: mine }, nav: { recent: { filter: mine } } }])
    watched.forget()
    expect(await ids('calls', mine, as('member'))).toEqual([7, 900])
    for (const table of ['calls', 'call_participants']) expect(seqScansOf(await plans(table), table)).toEqual([])
  })

  it('opens the list whole, and names nothing of the filter, for a reader who may not read who takes part', async () => {
    const headers = as('outsider')
    const { views } = await read('/meta', headers) as { views: Array<{ resource: string }> }
    const shown = views.find((one) => one.resource === 'calls')
    expect(shown).toMatchObject({ list: { columns: ['id', 'subject'] } })
    expect(JSON.stringify(shown)).not.toContain('call_participants')
  })

  it('leaves out the branches of apps the reader may read, in every organization they are in, in one statement', async () => {
    watched.forget()
    expect(await ids('apps', overview, as('member', { 2: 'member' }))).toEqual([1, 2, 19801, 19802, 19901, 19902])
    const sent = watched.sent.filter(({ text }) => text.includes('app_links'))
    expect(sent.length).toBeGreaterThan(0)
    expect(sent.every(({ text }) => text.includes('union all'))).toBe(true)
    const found = await plans('app_links')
    expect(found.every((plan) => /Anti Join/.test(plan))).toBe(true)
    for (const table of ['apps', 'app_links']) expect(seqScansOf(found, table)).toEqual([])
  })

  it("reads each organization under the reader's access there: a branch shows where its parent is not theirs", async () => {
    // A guest reads the shared apps alone, each a branch of one that is not shared
    expect(await ids('apps', `${overview} AND id < 500`, as('member', { 2: 'guest' }))).toEqual([1, 102, 302])
    expect(await ids('apps', `${overview} AND id < 500`, as('member', { 2: 'member' }))).toEqual([1, 2])
  })

  it("counts and lists the same apps in a page's blocks, as its plan reads them, each in one statement served by an index", async () => {
    const headers = as('member', { 2: 'member' })
    const { pages } = await read('/meta', headers) as { pages: Array<{ reads: { reads: PlanRead[] } }> }
    const [count, table] = pages[0]!.reads.reads
    expect([count!.kind, table!.kind]).toEqual(['count', 'list'])
    watched.forget()
    expect(await read(`/v1/apps?filter=${encodeURIComponent(count!.filter!)}&page_size=1&count=exact`, headers)).toMatchObject({ total_size: 6 })
    expect(await ids('apps', table!.filter!, headers)).toEqual([1, 2, 19801, 19802, 19901, 19902])
    const sent = watched.sent.filter(({ text }) => text.includes('app_links'))
    expect(sent.every(({ text }) => text.includes('union all'))).toBe(true)
    const found = await plans('app_links')
    for (const name of ['apps', 'app_links']) expect(seqScansOf(found, name)).toEqual([])
  })

  it("leaves a page's blocks out for a reader who may not read the related records", async () => {
    const { pages } = await read('/meta', as('outsider')) as { pages: unknown[] }
    expect(pages).toMatchObject([{ name: 'overview', reads: { reads: [] } }])
    expect(JSON.stringify(pages)).not.toContain('app_links')
  })

  it('leaves out an organization where the reader may not read the related records', async () => {
    expect(await ids('apps', overview, as('member', { 2: 'outsider' }))).toEqual([1, 19801, 19901])
  })

  it('keeps the related records of one organization from the records of another', async () => {
    await database.exec("insert into app_links values (50001, 2, 1, 2, 'branch')")
    expect(await ids('apps', `${overview} AND id = 1`, as('member', { 2: 'member' }))).toEqual([1])
    expect(await ids('apps', 'related(id, app_links.app_id, (kind = "branch")) AND in(id, 1, 101, 102)', as('member', { 2: 'member' }))).toEqual([101, 102])
  })
  it('ties each record to its organization by value, however a membership writes its uuid', async () => {
    for (const headers of [inTeams(team(1), team(2)), inTeams(team(1).toUpperCase(), team(2).toUpperCase())]) {
      expect(await ids('boards', 'related(id, pins.board_id)', headers)).toEqual([1, 3])
      expect(await ids('boards', 'NOT related(id, pins.board_id)', headers)).toEqual([2, 4])
    }
  })
})
