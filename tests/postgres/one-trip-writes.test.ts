import { Kysely, sql } from 'kysely'
import pg from 'pg'
import { afterEach, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { createAdmin } from '@protobase/server'
import { appDialect, appPool } from '@protobase/server/internal'
import { databaseUrl, poolerReachable, poolerUrl, serverUrl } from '../../scripts/test-db/templates'
import { openPostgresDatabase, postgresTemplateReady } from '../../test-support/postgres-database'
import { openRoundTripProxy } from '../../test-support/round-trip-proxy'
import { signTestToken, testAuthenticator } from '../../test-support/server'

const opened: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of opened.splice(0).reverse()) await close()
})

const memos = resource('memos')
  .table('memos')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    title: f.text(),
    updated_at: f.timestamp().readOnly(),
    parent_id: f.relation('memos').optional(),
    parent_title: f.text().lookup({ via: 'parent_id', field: 'title' }),
  })
  .primaryKey((r) => r.id)

const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id)

// The API over a fresh database, reached at `server` through a proxy that counts round trips from after the app started.
const openApi = async (server: string) => {
  const database = await openPostgresDatabase('empty')
  opened.push(database.close)
  await database.exec(`
    create table memos (id integer generated always as identity primary key, title text not null, updated_at timestamptz not null default now(), parent_id integer references memos);
    insert into memos (title) values ('first');
    update memos set parent_id = 1;
    create table notes (id integer generated always as identity primary key, title text not null);
  `)
  const proxy = await openRoundTripProxy(databaseUrl(new URL(database.url).pathname.slice(1), server))
  opened.push(proxy.close)
  const db = new Kysely<any>({ dialect: appDialect(appPool(pg, proxy.url, 1)) })
  opened.push(() => db.destroy())
  const app = createAdmin({ resources: [memos, notes], db, authenticate: testAuthenticator })
  await sql`select 1`.execute(db)
  const call = (path: string, init: { method: string; headers?: Record<string, string>; body?: unknown }) =>
    app.request(`/api/v1/${path}`, {
      method: init.method,
      headers: { authorization: `Bearer ${signTestToken({ roles: ['admin'] })}`, 'content-type': 'application/json', ...init.headers },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    })
  const { headers } = await call('memos/1', { method: 'GET' })
  proxy.reset()
  return { call, proxy, etag: headers.get('etag')! }
}

const scenarios = (server: () => string) => {
  it("reads a lookup through the record's own table after the write, in the same round trip", async () => {
    const { call, proxy, etag } = await openApi(server())
    const updated = await call('memos/1', { method: 'PATCH', headers: { 'if-match': etag }, body: { title: 'renamed' } })
    expect(await updated.json()).toMatchObject({ title: 'renamed', parent_title: 'renamed' })
    expect(proxy.trips()).toBe(1)
  })

  it('creates a record in one round trip, and one with lookup fields in its own transaction', async () => {
    const { call, proxy } = await openApi(server())
    const created = await call('notes', { method: 'POST', body: { title: 'plain' } })
    expect(created.status).toBe(201)
    expect(await created.json()).toMatchObject({ id: 1, title: 'plain' })
    expect(proxy.trips()).toBe(1)
    const linked = await call('memos', { method: 'POST', body: { title: 'second', parent_id: 1 } })
    expect(await linked.json()).toMatchObject({ id: 2, title: 'second', parent_title: 'first' })
    expect(proxy.trips()).toBeGreaterThan(2)
  })

  it('updates a record with its ETag in one round trip, and its new ETag reads back', async () => {
    const { call, proxy, etag } = await openApi(server())
    const updated = await call('memos/1', { method: 'PATCH', headers: { 'if-match': etag }, body: { title: 'changed' } })
    expect(updated.status).toBe(200)
    expect(await updated.json()).toMatchObject({ id: 1, title: 'changed' })
    expect(proxy.trips()).toBe(1)
    const read = await call('memos/1', { method: 'GET' })
    expect(read.headers.get('etag')).toBe(updated.headers.get('etag'))
    expect(read.headers.get('etag')).not.toBe(etag)
  })

  it('answers 412 for an ETag that changed and 404 for a missing record, each in one round trip, and writes nothing', async () => {
    const { call, proxy, etag } = await openApi(server())
    expect((await call('memos/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'moved on' } })).status).toBe(200)
    proxy.reset()
    expect((await call('memos/1', { method: 'PATCH', headers: { 'if-match': etag }, body: { title: 'stale' } })).status).toBe(412)
    expect((await call('memos/9', { method: 'PATCH', headers: { 'if-match': etag }, body: { title: 'stale' } })).status).toBe(404)
    expect(proxy.trips()).toBe(2)
    expect(await (await call('memos/1', { method: 'GET' })).json()).toMatchObject({ title: 'moved on' })
  })

  it('deletes a record in one round trip', async () => {
    const { call, proxy, etag } = await openApi(server())
    expect((await call('memos/1', { method: 'DELETE', headers: { 'if-match': etag } })).status).toBe(204)
    expect(proxy.trips()).toBe(1)
    expect((await call('memos/1', { method: 'GET' })).status).toBe(404)
  })
}

describe.skipIf(!(await postgresTemplateReady('empty')))('API writes in one round trip on Postgres', () => {
  scenarios(() => serverUrl)
})

describe.skipIf(!(await postgresTemplateReady('empty')) || !(await poolerReachable()))('API writes in one round trip through PgBouncer', () => {
  scenarios(() => poolerUrl)
})
