import { sql } from 'kysely'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { z } from 'zod'
import { defineRoles, f, resource, view } from '@protobase/schema'
import { badRequest, createAdmin, defineFunction } from '@protobase/server'
import { captureSchemaSql } from '@protobase/server/internal/migrations'
import { betterAuthAuthenticator } from '../../packages/server/src/better-auth/authenticator'
import { buildAuth } from '../../packages/server/src/better-auth/create-auth'
import { storeNames } from '../../packages/server/src/better-auth/store/store-names'
import { issueToken } from '../../packages/server/src/better-auth/tokens'
import { startJobs } from '../../packages/server/src/jobs/runtime'
import { jobsSchemaSql } from '../../packages/server/src/jobs/jobs-module'
import { grantModule } from '../../packages/server/src/record-grants/module'
import { latestModel, moduleDifference, retiredDifference } from '../../packages/server/src/schema-modules/module-difference'
import { modulesSql } from '../../packages/server/src/schema-modules/modules-sql'
import { neededModules } from '../../packages/server/src/schema-modules/needed-modules'
import { openPostgresDatabase, postgresTemplateReady, statementTimeoutMs } from '../../test-support/postgres-database'
import { origin, rpcResult, secret } from '../auth/host-token-support'

const apps = resource('apps').table('apps').fields({
  id: f.integer(), deleted_at: f.timestamp().optional().readOnly(), org: f.text(),
}).primaryKey((r) => r.id).softDelete((r) => r.deleted_at).tenant((r) => r.org)
const branches = resource('branches').table('branches').fields({
  id: f.integer(), app_id: f.relation('apps').filterable(), parent_ref: f.integer().column('app_id'),
  name: f.text(), runs: f.integer().readOnly(), version: f.integer().readOnly(),
}).primaryKey((r) => r.id).actionCapabilities({ deploy: 'Deploy' })
  .recordGrants({ parent: (r) => r.app_id, actions: ['read', 'update', 'deploy'] })
const stock = resource('stock').table('stock').fields({ store: f.text(), item: f.bigint(), quantity: f.integer() })
  .primaryKey((r) => [r.store, r.item]).recordGrants({ actions: ['read'] })
const labels = resource('labels').table('labels').fields({ code: f.text() })
  .primaryKey((r) => r.code).recordGrants({ actions: ['read'] })
const builds = resource('builds').table('builds').fields({ id: f.integer(), branch_id: f.relation('branches') })
  .primaryKey((r) => r.id).parent((r) => r.branch_id, 'read').live()
const withLookup = resource('builds').table('builds').fields({
  id: f.integer(), branch_id: f.relation('branches'), branch_name: f.text().lookup({ via: 'branch_id', field: 'name' }),
}).primaryKey((r) => r.id).live()
  .reader('title', { field: f.text(), reads: (r) => [r.branch_name], compute: (rows) => rows.map((row) => typeof row.branch_name === 'string' ? row.branch_name : undefined) })
const deploy = branches.actionCapability('deploy')
const roles = defineRoles<'branches' | 'builds'>({
  admin: ['*'], viewer: ['builds.read'], limited: [{ 'branches.read': { filter: 'id = 10' } }, { 'branches.update': { filter: 'parent_ref = 1' } }],
})
const right = (key: number | string, action: string) => ['apps', 1, 'branches', key, 'action:' + action]

const prepare = async (options: {
  rowPermissions?: boolean | { except: string[] }
  beforeWrite?: (pid: number) => Promise<void>
  live?: boolean | 'lookup'
  socket?: boolean
  padded?: boolean
} = {}) => {
  const database = await openPostgresDatabase('auth')
  const auth = await buildAuth({
    database: { dialect: database.dialect, type: 'postgres' }, baseURL: origin, secret, mailer: false, mcp: true,
    organizations: { default: { id: 'default', name: 'Default', slug: 'default' } }, roles: { viewer: 'Viewer', limited: 'Limited' },
  })
  const resources = [apps, branches, stock, labels, ...(options.live ? [options.live === 'lookup' ? withLookup : builds] : [])]
  const modules = neededModules({ models: resources.map((r) => r.toModel()), signIn: true, authStore: storeNames(auth), jobs: [], views: [] })
  await database.exec(`
    create table stock (store text, item bigint, quantity int, primary key (store, item));
    insert into stock values ('A',9007199254740993,4),('B',9007199254740993,6);
    create table labels (code ${options.padded ? 'char(7)' : 'text'} primary key);
    insert into labels values ('*'),('another');
    create table apps (id int primary key, org text not null, deleted_at timestamptz);
    create index on apps(org);
    create table branches (id int primary key, app_id int references apps, name text, runs int, version int not null default 1);
    create index on branches(app_id);
    insert into apps values (1,'default'),(2,'default'),(3,'other');
    insert into branches values (10,1,'Development',0),(11,1,'Production',0),(12,2,'Another',0);
    insert into "user" (id, name, email, email_verified, role)
      select id,id,id || '@example.com',true,case when id='owner' then 'admin' else 'user' end from unnest(array['owner','anna','sam','pat']) id;
    insert into member (id, organization_id, user_id, role, created_at, app_roles) values
      ('a','default','owner','owner',now(),'[]'),('b','default','anna','admin',now(),'["viewer"]'),
      ('c','default','sam','member',now(),'["viewer"]'),('d','default','pat','admin',now(),'["limited"]');
    ${modulesSql({ record_grants: modules.record_grants })}
  `)
  const input = modules.record_grants!
  expect(await grantModule.read(database.db, input)).toEqual(latestModel(grantModule, input))
  await database.exec(jobsSchemaSql())
  if (options.live) {
    await database.exec(`
      create table builds (id int primary key, branch_id int references branches);
      create index on builds(branch_id);
      insert into builds values (1,10);
      ${captureSchemaSql(resources.map((r) => r.toModel()))}
      create table changes.revocations (sid text, exp bigint);
    `)
  }
  const authenticate = betterAuthAuthenticator({ auth })
  const app = await createAdmin({
    realtime: { relay: { url: 'http://127.0.0.1:1', app: 'test', apiKey: 'a'.repeat(40), ticketKey: 't'.repeat(40), channels: {} } },
    db: database.db, auth, resources, liveAccess: 'a1',
    authenticate: options.live ? Object.assign(async (req: Request) => ({ ...await authenticate(req), accessToken: { id: 'list', expiresAt: Infinity } }), authenticate) : authenticate,
    views: [view<typeof branches>('branches').actions((a) => [a.flow('release', { label: 'Deploy', steps: [{ call: 'publish', body: { id: '{{id}}' } }] })])],
    functions: {
      publish: defineFunction({ capability: deploy, target: 'id', body: z.object({ id: z.number().int() }) }, async (_req, { body, db, acceptWebSocket }) => {
        expect(db.isTransaction).toBe(true)
        // Another connection cannot move the validated row or remove its parent while the function runs.
        expect((await sql`select id from branches where id = ${body.id} for update skip locked`.execute(database.db)).rows).toEqual([])
        expect((await sql`select id from apps where id = 1 for update skip locked`.execute(database.db)).rows).toEqual([])
        if (options.beforeWrite) await options.beforeWrite((await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(db)).rows[0]!.pid)
        await sql`update branches set runs = runs + 1 where id = ${body.id}`.execute(db)
        if (options.socket) return acceptWebSocket({})
        return Response.json({ deployed: body.id })
      }),
      rename: defineFunction({ capability: deploy, target: 'id', body: z.object({ id: z.number().int(), fail: z.boolean().optional() }) }, async (_req, { body, db, records, caller }) => {
        const timeout = () => sql`select current_setting('statement_timeout') as at`.execute(db).then(({ rows }) => rows)
        const before = await timeout()
        // Sent at once, so each waits for the one before. The refusal leaves the transaction usable.
        const [updated, sibling, refused, seen] = await Promise.allSettled([
          records.update('branches', body.id, { name: 'Renamed' }), records.update('branches', 12, { name: 'Sibling' }), records.update('branches', 11, { name: 'Refused' }),
          (await caller()).records.list('branches'),
        ])
        expect(updated).toMatchObject({ status: 'fulfilled', value: { record: { name: 'Renamed' } } })
        expect(sibling).toMatchObject({ status: 'fulfilled', value: { record: { name: 'Sibling' } } })
        expect(refused).toMatchObject({ status: 'rejected', reason: { status: 404 } })
        expect(seen).toMatchObject({ status: 'fulfilled', value: { items: [{ id: body.id, name: 'Renamed' }, { id: 12, name: 'Sibling' }] } })
        expect(await records.get('branches', body.id)).toMatchObject({ record: { name: 'Renamed' } })
        expect(await timeout()).toEqual(before)
        expect((await sql`select from branches where name in ('Renamed', 'Sibling')`.execute(database.db)).rows).toEqual([])
        if (body.fail) throw badRequest('stopped', 'Stopped after writing')
        return Response.json({ renamed: body.id })
      }),
    },
    options: { roles, statementTimeoutMs, rowPermissions: options.rowPermissions, mcp: { writes: { rolesWithoutApproval: ['viewer'] } } },
  })
  onTestFinished(() => app.stopHolding())
  const jobs = await startJobs({ db: database.db, jobs: app.jobs, work: false, onError: (error) => { throw error } })
  onTestFinished(() => jobs.stop())
  const tokenOf = async (user: string) => (await issueToken(auth, { email: user + '@example.com', organization: 'default' })).token
  const request = async (user: string, path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST', held?: string) => {
    const token = held ?? await tokenOf(user)
    return app.request(origin + '/api/' + path, {
      method, headers: { ...(options.live && { prefer: 'live' }), authorization: 'Bearer ' + token, 'content-type': 'application/json', 'if-match': '*',
        host: new URL(origin).host, accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })
  }
  const mcp = async (name: string, key: number, data?: object) => {
    const args = { resource: 'branches', key, ...(data && { data, etag: '*' }), ...(name === 'run_action' && { action: 'release' }) }
    const result = await rpcResult(await request('anna', 'mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }))
    return JSON.parse(result.content[0].text)
  }
  const grant = async (selector: unknown[], delegable = false) => {
    const response = await request('owner', 'record-grants/grant', { memberId: 'b', right: selector, delegable })
    expect(response.status, await response.clone().text()).toBe(200)
    expect(await response.json()).toEqual({ changed: true })
  }
  const run = (id: number) => request('anna', 'functions/publish', { id })
  return { database, request, tokenOf, mcp, grant, run, input, auth }
}

describe.skipIf(!(await postgresTemplateReady('auth')))('record grants on Postgres', () => {
  it('pages the grant tree with readable names and delegation hints for a member manager', async () => {
    const { request, grant } = await prepare()
    const list = (user: string, body: object) => request(user, 'record-grants/list', body)
    const read = async (user: string, body: object) => {
      const response = await list(user, body)
      expect(response.status, await response.clone().text()).toBe(200)
      return response.json()
    }
    await grant(right(10, 'read'))
    await grant(right(10, 'deploy'), true)
    await grant(right(11, 'deploy'))
    await grant(right('*', 'update'))
    expect(await (await request('owner', 'auth/status')).json()).toMatchObject({ organizations: { recordGrants: true } })
    expect((await list('sam', { summary: true })).status).toBe(403)
    expect((await read('anna', { summary: true })).members).toEqual(expect.arrayContaining([
      { memberId: 'a', full: true, records: 0, wildcards: 0 },
      { memberId: 'b', full: false, records: 2, wildcards: 1 },
    ]))
    const branch = { memberId: 'b', branch: ['apps', 1, 'branches'], fields: ['name'] }
    const { nodes } = await read('anna', branch)
    expect(nodes).toMatchObject([
      { key: '*', allowed: [], actions: [{ name: 'update', delegable: false }] },
      { key: 10, record: { id: 10, name: 'Development' }, allowed: ['deploy'] },
      { key: 11, allowed: [], actions: [{ name: 'deploy', delegable: false }] },
    ])
    expect(nodes[2]).not.toHaveProperty('record')
    expect(nodes[1].fromAll).toEqual([right('*', 'update')])
    expect((await read('owner', { ...branch, afterKey: 10 })).nodes).toMatchObject([
      { key: 11, record: { name: 'Production' }, allowed: ['read', 'update', 'deploy', '*'] },
    ])
    // The branch reads by its indexed key. A client filter still needs a filterable field.
    const refused = await list('owner', { ...branch, pick: { filter: 'id = 10' } })
    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({ errors: [{ code: 'not-filterable' }] })
    expect((await list('owner', { ...branch, pick: { filter: { requiresKeyQuery: true } } })).status).toBe(400)
    expect((await read('anna', { ...branch, pick: {} })).nodes.map((node: { key: unknown }) => node.key)).toEqual(['*', 10])
    expect((await read('owner', { ...branch, pick: {} })).nodes.map((node: { key: unknown }) => node.key)).toEqual(['*', 10, 11])
    expect(await read('owner', { memberId: 'b', branch: ['apps'], fields: [] })).toMatchObject({
      nodes: [{ key: 1, below: 2, allBelow: ['branches'], actions: [], record: { id: 1 } }],
    })
  })

  it('keeps siblings separate on reads, writes, function calls and MCP, including after revocation', async () => {
    const { database, request, mcp, grant, run } = await prepare()
    // Metadata can describe the action before any authorization query is possible.
    await database.exec('alter table record_access.grants rename to unavailable')
    expect((await request('anna', 'meta')).status).toBe(200)
    await database.exec('alter table record_access.unavailable rename to grants')
    await grant(right(10, 'read'))
    await grant(right(10, 'deploy'))
    await grant(right(10, 'update'))
    const list = await request('anna', 'v1/branches')
    expect(await list.json()).toMatchObject({ items: [{ id: 10, permissions: { update: true, actions: ['deploy'] } }] })
    expect((await request('anna', 'v1/branches/11')).status).toBe(404)
    expect((await run(11)).status).toBe(403)
    expect((await request('anna', 'functions/publish', { id: '10' })).status).toBe(400)
    expect((await request('anna', 'v1/branches/11', { name: 'New' }, 'PATCH')).status).toBe(404)
    expect(await mcp('get_record', 11)).toMatchObject({ error: 'not-found' })
    expect(await mcp('run_action', 11)).toMatchObject({ error: 'not-found' })
    expect(await mcp('get_record', 10)).toMatchObject({ actions: [{ name: 'release' }] })
    expect((await run(10)).status).toBe(200)
    await mcp('run_action', 10)
    expect((await request('anna', 'v1/branches/10', { name: 'New' }, 'PATCH')).status).toBe(200)
    await grant(right(11, 'read'))
    expect(await (await request('anna', 'v1/branches/11')).json()).toMatchObject({ permissions: { update: false, actions: [] } })
    expect(await mcp('run_action', 11)).toMatchObject({ error: 'does-not-apply' })
    const revision = async () => (await sql<{ rev: string }>`select rev from token_revision where id = 'anna'`.execute(database.db)).rows[0]!.rev
    const before = Number(await revision())
    expect(await (await request('owner', 'record-grants/revoke', { memberId: 'b', right: right(10, 'deploy') })).json()).toEqual({ changed: true })
    expect(Number(await revision())).toBe(before + 1)
    const notices = await sql`select data->'commands' as sent from jobs.job where name = 'relay.send'`.execute(database.db)
    expect(notices.rows).toHaveLength(5)
    for (const notice of notices.rows) expect(notice).toMatchObject({ sent: [{ channel: 'people', users: ['anna'], event: 'refresh' }] })
    expect((await run(10)).status).toBe(403)
    expect((await sql`select runs from branches order by id`.execute(database.db)).rows).toEqual([{ runs: 2 }, { runs: 0 }, { runs: 0 }])
    expect((await sql`select operation, actor, "right" from record_access.audit order by id desc limit 1`.execute(database.db)).rows).toEqual([{ operation: 'DELETE', actor: 'owner', right: right(10, 'deploy') }])
  })

  it('ends tokens relying on a grant after a ban, a changed role and a removed membership', async () => {
    const { database, request, tokenOf, grant } = await prepare()
    await grant(right(11, 'read'))
    const read = (token?: string) => request('anna', 'v1/branches/11', undefined, 'GET', token)
    const endedBy = async (change: string) => {
      const token = await tokenOf('anna')
      expect((await read(token)).status).toBe(200)
      await database.exec(change)
      await vi.waitFor(async () => expect((await read(token)).status).toBe(401), { timeout: 5000 })
    }
    await endedBy(`update "user" set banned = true where id = 'anna'`)
    await expect(tokenOf('anna')).rejects.toThrow('is banned')
    await database.exec(`update "user" set banned = false where id = 'anna'`)
    await endedBy(`update member set app_roles = '["limited"]' where id = 'b'`)
    await endedBy(`delete from member where id = 'b'`)
    expect((await sql`select from record_access.grants`.execute(database.db)).rows).toEqual([])
    // The same membership id again inherits nothing.
    await database.exec(`insert into member (id, organization_id, user_id, role, created_at, app_roles) values ('b','default','anna','admin',now(),'["viewer"]')`)
    expect((await read()).status).toBe(404)
  })

  it('keeps a grant-dependent parent out of child live tokens before and after revocation', async () => {
    const { database, request, grant } = await prepare({ live: true })
    await grant(right(10, 'read'))
    // An unrestricted read in the very same deployment must be able to obtain a token.
    expect((await request('owner', 'v1/builds')).headers.get('protobase-live')).toBeTruthy()
    const before = await request('anna', 'v1/builds')
    expect(await before.json()).toMatchObject({ items: [{ id: 1 }] })
    expect(before.headers.get('protobase-live')).toBeNull()
    expect(await (await request('owner', 'record-grants/revoke', { memberId: 'b', right: right(10, 'read') })).json()).toEqual({ changed: true })
    await database.exec('insert into builds values (2,10)')
    const after = await request('anna', 'v1/builds')
    expect(after.headers.get('protobase-live')).toBeNull()
    expect(await after.json()).toMatchObject({ items: [] })
    expect((await request('anna', 'v1/builds/2')).status).toBe(404)
  })

  it.each(['builds/1?fields=branch_name', 'builds/1?fields=title', 'builds?fields=title'])('keeps grant-dependent lookups out of live tokens for %s', async (selection) => {
    const { request, grant } = await prepare({ live: 'lookup' })
    await grant(right(10, 'read'))
    const path = 'v1/' + selection
    expect((await request('owner', path)).headers.get('protobase-live')).toBeTruthy()
    expect((await request('anna', path.split('?')[0] + '?fields=id')).headers.get('protobase-live')).toBeTruthy()
    const result = await request('anna', path)
    expect(await result.text()).toContain('Development')
    expect(result.headers.get('protobase-live')).toBeNull()
  })

  it('rolls back a targeted handler that tries to open a socket after writing', async () => {
    const { database, grant, run } = await prepare({ socket: true })
    await grant(right(10, 'deploy'))
    const response = await run(10)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ type: 'urn:protobase:problem:invalid-socket-target' })
    expect((await sql`select runs from branches where id = 10`.execute(database.db)).rows).toEqual([{ runs: 0 }])
  })

  it('lets another connection commit a child insert while the target is locked', async () => {
    const { database, grant, run } = await prepare({ beforeWrite: async (pid) => {
      // The handler cannot finish until this separate transaction has committed.
      await database.db.transaction().execute(async (trx) => {
        await sql`set local lock_timeout = '500ms'`.execute(trx)
        await sql`insert into deployments (branch_id, writer) values (10, pg_backend_pid())`.execute(trx)
      })
      expect((await sql`select branch_id from deployments where writer <> ${pid}`.execute(database.db)).rows).toEqual([{ branch_id: 10 }])
    } })
    await database.exec('create table deployments (branch_id int references branches, writer int)')
    await grant(right(10, 'deploy'))
    expect((await run(10)).status).toBe(200)
  })

  it('serializes two calls writing the same target', async () => {
    let signal!: (pid: number) => void
    let release!: () => void
    const entered = new Promise<number>((resolve) => { signal = resolve })
    const proceed = new Promise<void>((resolve) => { release = resolve })
    const { database, grant, run } = await prepare({ beforeWrite: (pid) => {
      signal(pid)
      return proceed
    } })
    await grant(right(10, 'deploy'))
    const first = run(10)
    const pid = await entered
    const second = run(10)
    try {
      expect((await sql`select id from apps where id = 1 for share skip locked`.execute(database.db)).rows).toEqual([{ id: 1 }])
      expect((await sql`select id from branches where id = 10 for share skip locked`.execute(database.db)).rows).toEqual([])
      await vi.waitFor(async () => {
        const waiting = await sql`select 1 from pg_stat_activity where datname = current_database() and ${pid} = any(pg_blocking_pids(pid))`.execute(database.db)
        expect(waiting.rows).toHaveLength(1)
      })
    } finally {
      release()
    }
    expect((await Promise.all([first, second])).map((r) => r.status)).toEqual([200, 200])
    expect((await sql`select runs from branches where id = 10`.execute(database.db)).rows).toEqual([{ runs: 2 }])
  })

  it('revokes retired grants through the audit trigger, even when keeping the module tables', async () => {
    const { database, grant, input, auth, run } = await prepare()
    await database.exec("insert into labels values ('branches')")
    const other = ['labels', 'branches', 'action:read']
    await grant(other)
    await grant(right(10, 'deploy'))
    await grant(right('*', 'read'))
    const models = [stock, labels].map((r) => r.toModel())
    const rest = neededModules({ models, signIn: true, authStore: storeNames(auth), jobs: [], views: [] }).record_grants!
    const removed = moduleDifference(grantModule, rest, latestModel(grantModule, input))
    const revision = async () => Number((await sql<{ rev: string }>`select rev from token_revision where id = 'anna'`.execute(database.db)).rows[0]!.rev)
    const before = await revision()
    await database.exec(removed.sql!)
    expect(await revision()).toBeGreaterThan(before)
    expect((await sql`select "right" from record_access.grants`.execute(database.db)).rows).toEqual([{ right: other }])
    const retired = retiredDifference(grantModule, removed.model)
    await database.exec(retired.sql!)
    expect((await sql`select * from record_access.grants`.execute(database.db)).rows).toEqual([])
    expect((await sql`select "right" from record_access.audit where operation = 'DELETE'`.execute(database.db)).rows)
      .toEqual(expect.arrayContaining([{ right: right(10, 'deploy') }, { right: right('*', 'read') }, { right: other }]))
    await database.exec(`delete from branches where id = 10; insert into branches values (10,1,'Reused',0);
      ${moduleDifference(grantModule, input, retired.model).sql}`)
    expect((await run(10)).status).toBe(403)
  })

  it('cleans up named keys at their former depth after the parent declaration changes', async () => {
    const { database, grant, input, auth, run, request } = await prepare()
    await grant(right(10, 'deploy'))
    await grant(right(11, 'deploy'))
    const last = ['apps', '*', 'branches', 12, 'action:deploy']
    await grant(last)
    const wildcard = right('*', 'read')
    await grant(wildcard)
    // Keep both resources declared, so retiring a resource cannot remove the grants for us.
    const models = [apps.recordGrants({ actions: [] }), branches.recordGrants({ actions: ['read', 'deploy'] }), stock, labels].map((r) => r.toModel())
    const roots = neededModules({ models, signIn: true, authStore: storeNames(auth), jobs: [], views: [] }).record_grants!
    const changed = moduleDifference(grantModule, roots, latestModel(grantModule, input))
    await database.exec(changed.sql!)
    const grants = async () => (await sql`select "right" from record_access.grants`.execute(database.db)).rows
    expect(await grants()).toHaveLength(4)
    await database.exec('delete from branches where id = 10; update branches set id = 21 where id = 11')
    const remaining = await grants()
    expect(remaining).toEqual(expect.arrayContaining([{ right: wildcard }, { right: last }]))
    expect(remaining).toHaveLength(2)
    await database.exec('truncate branches')
    expect(await grants()).toEqual([{ right: wildcard }])
    await database.exec(`insert into branches values (10,1,'Replacement',0);
      ${moduleDifference(grantModule, input, changed.model).sql}`)
    expect((await run(10)).status).toBe(403)
    expect((await request('anna', 'v1/branches/10')).status).toBe(200)
  })

  it('writes through records in the transaction that holds the target, and rolls back with the handler', async () => {
    const { database, request, grant } = await prepare()
    for (const action of ['read', 'update', 'deploy']) await grant(right(10, action))
    for (const action of ['read', 'update']) await grant(['apps', 2, 'branches', 12, `action:${action}`])
    const names = async () => (await sql<{ name: string }>`select name from branches order by id`.execute(database.db)).rows.map(({ name }) => name)
    const failed = await request('anna', 'functions/rename', { id: 10, fail: true })
    expect(await failed.json()).toMatchObject({ type: 'urn:protobase:problem:stopped' })
    expect(await names()).toEqual(['Development', 'Production', 'Another'])
    const renamed = await request('anna', 'functions/rename', { id: 10 })
    expect(await renamed.json()).toEqual({ renamed: 10 })
    expect(await names()).toEqual(['Renamed', 'Production', 'Sibling'])
  })

  it.each(['same table', 'rename', 'existing copy', 'new copy'])('keeps cleanup during a migration rekey when retiring a parent declaration (%s)', async (move) => {
    const { database, input, auth, grant } = await prepare()
    const before = neededModules({ models: [apps.recordGrants({ actions: ['read'] }), branches, stock, labels].map((r) => r.toModel()),
      signIn: true, authStore: storeNames(auth), jobs: [], views: [] }).record_grants!
    await database.exec(moduleDifference(grantModule, before, latestModel(grantModule, input)).sql!)
    await database.exec("insert into apps (id, org) values (4, 'default')")
    const named = ['apps', 4, 'branches', '*', 'action:read']
    await grant(named)
    await grant(right('*', 'read'))
    const table = move === 'same table' ? 'apps' : 'moved_apps'
    const copy = 'create table moved_apps (like apps including all); insert into moved_apps select * from apps;'
    if (move === 'existing copy') await database.exec(copy)
    const next = neededModules({ models: [apps.table(table), branches, stock, labels].map((r) => r.toModel()),
      signIn: true, authStore: storeNames(auth), jobs: [], views: [] }).record_grants!
    const migration = moduleDifference(grantModule, next, latestModel(grantModule, before))
    await database.exec(`${migration.tables ?? ''}
      ${move === 'rename' ? 'alter table apps rename to moved_apps;' : ''}
      ${move === 'new copy' ? copy : ''}
      update ${table} set id = 5 where id = 4;
      insert into ${table} (id, org) values (4, 'default');
      ${migration.objects}`)
    // Another table has no cleanup history. Only selectors with a wildcard here can survive.
    const kept = move.endsWith('copy') ? [] : [{ right: right('*', 'read') }]
    expect((await sql`select "right" from record_access.grants`.execute(database.db)).rows).toEqual(kept)
    expect((await sql`select "right" from record_access.audit where operation = 'DELETE'`.execute(database.db)).rows).toContainEqual({ right: named })
  })

  it('refuses a parent key that is unique only within a tenant', async () => {
    const { database, input } = await prepare()
    await database.exec(`alter table apps drop constraint apps_pkey cascade;
      create unique index by_org on apps (org, id);
      create unique index limited on apps (id) where org = 'default';
      insert into apps (id, org) values (1, 'other')`)
    await expect(database.exec(moduleDifference(grantModule, input, undefined).objects!)).rejects.toThrow('recordGrants needs a unique index on "apps" (id)')
  })

  it('revokes named grants before a changed key type can match a reused key in a list', async () => {
    const { database, grant, request, input, auth } = await prepare()
    await database.exec("delete from labels; insert into labels values ('1')")
    const named = ['labels', '1', 'action:read']
    await grant(named)
    const wildcard = ['labels', '*', 'action:read']
    expect((await request('owner', 'record-grants/grant', { memberId: 'c', right: wildcard, all: true })).status).toBe(200)
    const numbered = resource('labels').table('labels').fields({ code: f.integer() })
      .primaryKey((r) => r.code).recordGrants({ actions: ['read'] })
    const models = [apps, branches, stock, numbered].map((r) => r.toModel())
    const next = neededModules({ models, signIn: true, authStore: storeNames(auth), jobs: [], views: [] }).record_grants!
    const migration = moduleDifference(grantModule, next, latestModel(grantModule, input))
    // App migrations run before the framework's object statements.
    expect(migration.tables).toBeUndefined()
    await database.exec(`
      alter table labels alter column code type integer using code::integer;
      ${migration.objects}`)
    expect(await grantModule.read(database.db, next)).toEqual(migration.model)
    expect((await sql`select "right" from record_access.audit where operation = 'DELETE'`.execute(database.db)).rows).toEqual([{ right: named }])
    await database.exec('delete from labels where code = 1; insert into labels values (1)')
    expect((await sql`select membership_id, "right" from record_access.grants`.execute(database.db)).rows).toEqual([{ membership_id: 'c', right: wildcard }])
    const app = await createAdmin({ db: database.db, auth, authenticate: betterAuthAuthenticator({ auth }), resources: [apps, branches, stock, numbered], options: { roles, statementTimeoutMs } })
    onTestFinished(() => app.stopHolding())
    const list = async (email: string) => {
      const { token } = await issueToken(auth, { email, organization: 'default' })
      return (await app.request(origin + '/api/v1/labels', { headers: { authorization: 'Bearer ' + token, host: new URL(origin).host } })).json()
    }
    expect(await list('anna@example.com')).toMatchObject({ items: [] })
    expect(await list('sam@example.com')).toMatchObject({ items: [{ code: 1 }] })
  })

  it('quotes the cleanup body even when a key column contains dollar signs and a quote', async () => {
    const { database, grant, input, auth } = await prepare()
    await grant(['labels', 'another', 'action:read'])
    const renamed = resource('labels').table('labels').fields({ code: f.text().column("code$$'suffix") })
      .primaryKey((r) => r.code).recordGrants({ actions: ['read'] })
    const models = [apps, branches, stock, renamed].map((r) => r.toModel())
    const next = neededModules({ models, signIn: true, authStore: storeNames(auth), jobs: [], views: [] }).record_grants!
    await database.exec(`alter table labels rename column code to "code$$'suffix";
      ${moduleDifference(grantModule, next, latestModel(grantModule, input)).sql}
      delete from labels where "code$$'suffix" = 'another';`)
    expect((await sql`select * from record_access.grants`.execute(database.db)).rows).toEqual([])
  })

  it('removes all cleanup triggers at the old table when a resource moves', async () => {
    const { database, grant, input, auth } = await prepare()
    await grant(right(10, 'read'))
    const models = [apps, branches.table('new_branches'), stock, labels].map((r) => r.toModel())
    const moved = neededModules({ models, signIn: true, authStore: storeNames(auth), jobs: [], views: [] }).record_grants!
    const migration = moduleDifference(grantModule, moved, latestModel(grantModule, input))
    expect(migration.breaks).toEqual(['it drops its cleanup of branches on the table it had, which the code before still runs with'])
    await grant(right('*', 'read'))
    await database.exec(`create table new_branches (like branches including all);
      insert into new_branches select * from branches;
      ${migration.sql}`)
    const rights = async () => (await sql<{ right: unknown }>`select "right" from record_access.grants`.execute(database.db)).rows.map((row) => row.right)
    // The rows of another table can be other records under the same keys.
    expect(await rights()).toEqual([right('*', 'read')])
    await database.exec("delete from record_access.grants")
    await database.exec(`insert into record_access.grants values ('b', '${JSON.stringify(right(10, 'read'))}', false);
      delete from branches where id = 10; truncate branches;`)
    expect(await rights()).toEqual([right(10, 'read')])
    await database.exec('delete from new_branches where id = 10')
    expect(await rights()).toEqual([])
  })

  it.each([false, { except: ['branches'] }])('keeps action permissions with rowPermissions %j', async (rowPermissions) => {
    const { request, grant } = await prepare({ rowPermissions })
    await grant(right('*', 'read'))
    await grant(right(10, 'deploy'))
    const list = await (await request('anna', 'v1/branches?fields=name&etag=false')).json()
    expect(list.items).toEqual([
      { name: 'Development', permissions: { actions: ['deploy'] } },
      { name: 'Production', permissions: { actions: [] } },
    ])
  })

  it('uses the locked char(n) key for reads, delegation, lookup, revocation and cleanup on reuse', async () => {
    const { database, request, grant } = await prepare({ padded: true })
    await database.exec("insert into labels values ('A')")
    const selector = ['labels', 'A', 'action:read']
    await grant(selector, true)
    const list = async () => (await request('anna', 'v1/labels')).json()
    expect(await list()).toMatchObject({ items: [{ code: 'A      ' }] })
    expect((await request('anna', 'v1/labels/A')).status).toBe(200)
    expect(await (await request('owner', 'record-grants/list', { path: ['labels', 'A'] })).json()).toEqual({
      grants: [{ memberId: 'b', right: ['labels', 'A      ', 'action:read'], delegable: true }],
    })
    const delegated = { memberId: 'c', right: selector }
    expect(await (await request('anna', 'record-grants/grant', delegated)).json()).toEqual({ changed: true })
    expect(await (await request('anna', 'record-grants/revoke', delegated)).json()).toEqual({ changed: true })
    await database.exec("delete from labels where code = 'A'; insert into labels values ('A')")
    expect((await sql`select * from record_access.grants`.execute(database.db)).rows).toEqual([])
    expect(await list()).toMatchObject({ items: [] })
    expect((await request('anna', 'v1/labels/A')).status).toBe(404)
  })

  it('preserves composite key types, reserves the text wildcard and removes named grants on deletion', async () => {
    const { database, request, grant } = await prepare()
    const key = ['A', '9007199254740993']
    const list = async () => (await request('anna', 'v1/stock')).json()
    await grant(['stock', key, 'action:read'])
    expect(await list()).toMatchObject({ items: [{ store: 'A', item: key[1], quantity: 4 }] })
    expect((await request('anna', 'v1/stock/B,9007199254740993')).status).toBe(404)
    const holders = () => request('owner', 'record-grants/list', { path: ['stock', key] }).then((res) => res.json())
    expect(await holders()).toEqual({ grants: [{ memberId: 'b', right: ['stock', key, 'action:read'], delegable: false }] })
    const named = { memberId: 'b', right: ['labels', '*', 'action:read'] }
    expect((await request('owner', 'record-grants/grant', named)).status).toBe(400)
    expect((await request('owner', 'record-grants/grant', { ...named, all: true })).status).toBe(200)
    await database.exec("delete from labels where code = '*'; delete from stock where store = 'A'; insert into stock values ('A',9007199254740993,9)")
    expect(await holders()).toEqual({ grants: [] })
    expect(await list()).toMatchObject({ items: [] })
    expect(await (await request('anna', 'v1/labels')).json()).toMatchObject({ items: [{ code: 'another' }] })
    await grant(['stock', key, 'action:read'])
    await database.exec("truncate stock; insert into stock values ('A',9007199254740993,8)")
    expect(await holders()).toEqual({ grants: [] })
    await database.exec("delete from member where id = 'b'")
    expect((await sql`select * from record_access.grants`.execute(database.db)).rows).toEqual([])
  })

  it('revokes named grants when the key moves to another column of the same type', async () => {
    const { database, grant, input, auth } = await prepare()
    await database.exec('alter table stock add alias text; update stock set alias = store; create unique index on stock (alias, item)')
    await grant(['stock', ['A', '9007199254740993'], 'action:read'])
    await grant(['stock', '*', 'action:read'])
    const aliased = resource('stock').table('stock').fields({ alias: f.text(), item: f.bigint(), quantity: f.integer() })
      .primaryKey((r) => [r.alias, r.item]).recordGrants({ actions: ['read'] })
    const next = neededModules({ models: [apps, branches, aliased, labels].map((r) => r.toModel()), signIn: true, authStore: storeNames(auth), jobs: [], views: [] }).record_grants!
    await database.exec(moduleDifference(grantModule, next, latestModel(grantModule, input)).sql!)
    expect((await sql`select "right" from record_access.grants`.execute(database.db)).rows).toEqual([{ right: ['stock', '*', 'action:read'] }])
  })

  it('lets a migration change or rename key columns and cleans up in a session that ran the trigger before', async () => {
    const { database, grant } = await prepare()
    await database.exec("insert into labels values ('one'),('two'),('three')")
    for (const key of ['one', 'two', 'three']) await grant(['labels', key, 'action:read'])
    const named = async (db = database.db) => (await sql<{ key: string }>`select "right" ->> 1 as key from record_access.grants order by 1`.execute(db)).rows.map(({ key }) => key)
    // One connection, which plans the trigger function on the first update.
    await database.db.connection().execute(async (db) => {
      await sql`update labels set code = code`.execute(db)
      await sql`alter table labels alter column code type varchar(100)`.execute(db)
      await sql`update labels set code = code`.execute(db)
      expect(await named(db)).toEqual(['one', 'three', 'two'])
      await sql`update labels set code = 'other' where code = 'one'`.execute(db)
      await sql`delete from labels where code = 'two'`.execute(db)
      expect(await named(db)).toEqual(['three'])
      // Under another name the trigger cannot tell which record changed, so no named grant is safe.
      await sql`alter table labels rename column code to label`.execute(db)
      await sql`update labels set label = label`.execute(db)
      expect(await named(db)).toEqual([])
    })
  })

  it('requires an independent update rule to move a branch, even if a grant covers both parents', async () => {
    const { request, grant, run } = await prepare()
    await grant(['apps', '*', 'branches', 12, 'action:read'])
    await grant(['apps', 2, 'branches', 12, 'action:update'])
    await grant(right('*', 'deploy'))
    const move = (user: string) => request(user, 'v1/branches/12', { app_id: 1 }, 'PATCH')
    const batch = { ops: [{ op: 'update', resource: 'branches', key: 12, data: { app_id: 1 }, etag: '*' }] }
    expect((await move('anna')).status).toBe(403)
    await grant(['apps', '*', 'branches', 12, 'action:update'])
    expect((await move('anna')).status).toBe(403)
    expect((await request('anna', 'v1/branches/12', { parent_ref: 1 }, 'PATCH')).status).toBe(403)
    // A parent that does not exist answers the same, so a refusal never tells which ones do.
    expect((await request('anna', 'v1/branches/12', { app_id: 99 }, 'PATCH')).status).toBe(403)
    expect((await request('anna', 'v1:batchWrite', batch)).status).toBe(403)
    expect((await request('anna', 'v1/branches/12', { app_id: '2', name: 'Same parent' }, 'PATCH')).status).toBe(200)
    expect((await request('anna', 'v1/branches/12', { app_id: 2, name: 'Renamed' }, 'PATCH')).status).toBe(200)
    expect((await run(12)).status).toBe(403)
    expect((await move('owner')).status).toBe(200)
    expect((await run(12)).status).toBe(200)
  })

  it('requires create separately and checks an independent update filter on both sides of a triggered move', async () => {
    const { database, request } = await prepare()
    const right = ['apps', '*', 'branches', '*', 'action:*']
    expect((await request('owner', 'record-grants/grant', { memberId: 'd', right })).status).toBe(200)
    expect((await request('pat', 'v1/branches', { id: 13, app_id: 1, name: 'New' })).status).toBe(403)
    await database.exec(`create function change_app() returns trigger language plpgsql as $$
      begin new.app_id := 3 - old.app_id; return new; end $$;
      create trigger change_app before update of name on branches for each row execute function change_app()`)
    for (const id of [10, 12]) expect((await request('pat', 'v1/branches/' + id, { name: 'Moved' }, 'PATCH')).status).toBe(403)
    expect((await sql`select app_id from branches where id in (10,12) order by id`.execute(database.db)).rows).toEqual([{ app_id: 1 }, { app_id: 2 }])
  })

  it.each(['PATCH', 'batch', 'MCP', 'after update'])('checks the parent a trigger writes on %s and rolls back an unauthorized move', async (route) => {
    const { database, request, grant, mcp } = await prepare()
    for (const action of ['read', 'update']) await grant(['apps', '*', 'branches', 12, 'action:' + action])
    await database.exec(`create function move_parent() returns trigger language plpgsql as $$
      begin
        if tg_when = 'BEFORE' then new.app_id := 1; else update branches set app_id = 1 where id = new.id; end if;
        return new;
      end $$;
      create trigger move_parent ${route === 'after update' ? 'after' : 'before'} update of name on branches for each row execute function move_parent()`)
    const data = { name: 'Moved' }
    if (route === 'MCP') expect(await mcp('update_record', 12, data)).toMatchObject({ error: 'access-denied' })
    else if (route === 'batch') expect((await request('anna', 'v1:batchWrite', { ops: [{ op: 'update', resource: 'branches', key: 12, data, etag: '*' }] })).status).toBe(403)
    else expect((await request('anna', 'v1/branches/12', data, 'PATCH')).status).toBe(403)
    const row = async () => (await sql`select app_id, name from branches where id = 12`.execute(database.db)).rows
    expect(await row()).toEqual([{ app_id: 2, name: 'Another' }])
    expect((await request('owner', 'v1/branches/12', data, 'PATCH')).status).toBe(200)
    expect(await row()).toEqual([{ app_id: 1, name: 'Moved' }])
  })

  it.each(['PATCH', 'batch', 'function'])('refuses a move by a trigger deferred to the commit on %s and rolls back', async (route) => {
    const { database, request, grant } = await prepare()
    for (const action of ['read', 'update']) await grant(['apps', '*', 'branches', 12, 'action:' + action])
    for (const action of ['read', 'update', 'deploy']) await grant(right(10, action))
    await database.exec(`create function move_parent() returns trigger language plpgsql as $$
      begin update branches set app_id = 1 where id = 12; return null; end $$;
      create constraint trigger move_parent after update of name on branches deferrable initially deferred
        for each row when (new.id = 12) execute function move_parent();
      alter table branches add constraint one_name unique (name) deferrable initially deferred`)
    const rename = (key: number, name: string) => ({ op: 'update', resource: 'branches', key, data: { name }, etag: '*' })
    const write = (user: string) => {
      if (route === 'PATCH') return request(user, 'v1/branches/12', { name: 'Moved' }, 'PATCH')
      if (route === 'batch') return request(user, 'v1:batchWrite', { ops: [rename(12, 'Development'), rename(10, 'Another')] })
      return request(user, 'functions/rename', { id: 10 })
    }
    const rows = async () => (await sql`select app_id, name from branches order by id`.execute(database.db)).rows
    const before = await rows()
    expect((await write('anna')).status).toBe(403)
    expect(await rows()).toEqual(before)
    // Without the move, the two names swap: each write alone breaks the deferred unique constraint.
    await database.exec('drop trigger move_parent on branches')
    expect((await write('anna')).status).toBe(200)
    expect((await rows())[2]).toMatchObject({ app_id: 2, name: { PATCH: 'Moved', batch: 'Development', function: 'Sibling' }[route] })
  })

  it('runs cleanup and audit as the migration owner when a different role serves writes', async () => {
    const { database, grant } = await prepare()
    await grant(right(10, 'read'))
    const role = `"writer_${crypto.randomUUID()}"`
    const client = await database.pool().connect()
    try {
      await client.query(`begin; create role ${role}; grant select, delete on branches to ${role}; set local role ${role}`)
      expect((await client.query('delete from branches where id = 10')).rowCount).toBe(1)
      await client.query(`reset role; grant usage on schema record_access to ${role};
        grant select, insert, delete, update (membership_id) on record_access.grants to ${role}; set local role ${role}`)
      expect((await client.query('select * from record_access.grants for share')).rows).toEqual([])
      await client.query('insert into record_access.grants values ($1,$2,false)', ['b', JSON.stringify(right(11, 'read'))])
      expect((await client.query("select has_table_privilege('record_access.audit', 'insert') as direct")).rows).toEqual([{ direct: false }])
      await client.query('reset role')
      expect((await client.query('select operation from record_access.audit order by id')).rows).toEqual([{ operation: 'INSERT' }, { operation: 'DELETE' }, { operation: 'INSERT' }])
      await client.query(`set local role ${role}`)
      await expect(client.query("update record_access.grants set membership_id = 'c'")).rejects.toThrow('Revoke the record grant')
    } finally {
      await client.query('rollback')
      client.release()
    }
  })

  it('rolls back the grant when the audit cannot be written', async () => {
    const { database, request, run } = await prepare()
    await database.exec("alter table record_access.audit add constraint only_removals check (operation = 'DELETE')")
    const response = await request('owner', 'record-grants/grant', { memberId: 'b', right: right(10, 'deploy') })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ type: 'urn:protobase:problem:invalid-record', detail: 'A check constraint rejected the record' })
    expect((await run(10)).status).toBe(403)
    expect((await sql`select * from record_access.grants`.execute(database.db)).rows).toEqual([])
  })

  it('refuses escalation in either direction and follows the current live ancestry', async () => {
    const { database, request, grant, run } = await prepare()
    await grant(right(10, 'deploy'), true)
    const change = (user: string, right: unknown[], op = 'grant') => request(user, 'record-grants/' + op, { memberId: 'c', right })
    expect((await change('sam', right(10, 'deploy'))).status).toBe(403)
    expect((await change('anna', right('*', 'deploy'))).status).toBe(403)
    expect((await change('anna', right(10, '*'), 'revoke')).status).toBe(403)
    expect((await change('pat', right(10, 'read'))).status).toBe(403)
    expect((await change('anna', right(10, 'deploy'))).status).toBe(200)
    expect((await change('owner', right(12, 'deploy'))).status).toBe(404)
    await grant(['apps', '*', 'branches', 12, 'action:read'])
    const page = (after?: unknown) => request('owner', 'record-grants/list', { memberId: 'b', limit: 1, after }).then((res) => res.json())
    const first = await page()
    const cursor = { memberId: 'b', right: ['apps', '*', 'branches', 12, 'action:read'] }
    expect(first).toEqual({ grants: [{ ...cursor, delegable: false }], next: cursor })
    expect(await page(first.next)).toEqual({ grants: [{ memberId: 'b', right: right(10, 'deploy'), delegable: true }] })
    const below = (app: number) => request('owner', 'record-grants/list', { path: ['apps', app] }).then((res) => res.json())
    expect(await below(1)).toMatchObject({ grants: [{ memberId: 'b', right: right(10, 'deploy') }, { memberId: 'c', right: right(10, 'deploy') }] })
    expect(await below(2)).toMatchObject({ grants: [{ memberId: 'b', right: ['apps', '*', 'branches', 12, 'action:read'] }] })
    await database.exec("update apps set deleted_at = now() where id = 1")
    expect((await run(10)).status).toBe(403)
    await database.exec("update apps set deleted_at = null where id = 1; delete from branches where id = 10; insert into branches values (10,1,'Reused',0)")
    expect((await run(10)).status).toBe(403)
    await grant(right('*', '*'))
    await database.exec("insert into branches values (13,1,'Later',0)")
    expect((await run(13)).status).toBe(200)
    expect((await run(12)).status).toBe(403)
    expect((await change('anna', right(13, 'deploy'))).status).toBe(403)
    await database.exec("update apps set deleted_at = now() where id = 1")
    expect((await request('anna', 'v1/branches/13')).status).toBe(404)
    expect(await (await request('anna', 'v1/branches')).json()).toMatchObject({ items: [{ id: 12 }] })
    await database.exec("update apps set deleted_at = null where id = 1")
    const holders = () => request('owner', 'record-grants/list', { path: ['apps', 1, 'branches', 13] }).then((res) => res.json())
    expect(await holders()).toEqual({ grants: [{ memberId: 'b', right: right('*', '*'), delegable: false }] })
    await grant(['apps', '*', 'branches', '*', 'action:read'])
    await database.exec("insert into branches values (14,3,'Private',0)")
    expect(await (await request('anna', 'v1/branches')).json()).toMatchObject({ items: [{ id: 10 }, { id: 11 }, { id: 12 }, { id: 13 }] })
    const firstBranch = await (await request('anna', 'v1/branches?page_size=1')).json()
    expect(firstBranch).toMatchObject({ items: [{ id: 10 }], next_page_token: expect.any(String) })
    const next = await request('anna', 'v1/branches?page_size=1&page_token=' + encodeURIComponent(firstBranch.next_page_token))
    expect(await next.json()).toMatchObject({ items: [{ id: 11 }] })
    expect((await request('anna', 'v1/branches/14')).status).toBe(404)
    await database.exec(`delete from "user" where id = 'anna'`)
    expect(await holders()).toEqual({ grants: [] })
  })
})
