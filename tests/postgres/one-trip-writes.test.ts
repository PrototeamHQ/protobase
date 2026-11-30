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

// What `cards`' update rule does once it has the stored record, before the write: the race tests change the row here.
let meanwhile = async () => {}

// A `.validate()` rule, a row filter on update and create, and a record-level update rule: each decided from the
// stored record or the input, so each write reads first.
const cards = resource('cards')
  .table('cards')
  .fields({ id: f.integer().readOnly(), title: f.text(), updated_at: f.timestamp().readOnly() })
  .primaryKey((r) => r.id)
  .validate((card) => (card.title === 'invalid' ? [{ field: 'title', message: 'Not a valid title' }] : undefined))
  .access({
    create: () => 'title != "frozen"',
    update: async (_, card) => {
      if (card!.title === 'sealed') return false
      await meanwhile()
      return 'title != "frozen"'
    },
  })

// The API over a fresh database, reached at `server` through a proxy that counts round trips from after the app started.
const openApi = async (server: string) => {
  const database = await openPostgresDatabase('empty')
  opened.push(database.close)
  await database.exec(`
    create table memos (id integer generated always as identity primary key, title text not null, updated_at timestamptz not null default now(), parent_id integer references memos);
    insert into memos (title) values ('first');
    update memos set parent_id = 1;
    create table notes (id integer generated always as identity primary key, title text not null);
    create table cards (id integer generated always as identity primary key, title text not null, updated_at timestamptz not null default now());
    insert into cards (title) values ('first'), ('sealed');
  `)
  const proxy = await openRoundTripProxy(databaseUrl(new URL(database.url).pathname.slice(1), server))
  opened.push(proxy.close)
  const db = new Kysely<any>({ dialect: appDialect(appPool(pg, proxy.url, 1)) })
  opened.push(() => db.destroy())
  const app = createAdmin({ resources: [memos, notes, cards], db, authenticate: testAuthenticator })
  await sql`select 1`.execute(db)
  const call = (path: string, init: { method: string; headers?: Record<string, string>; body?: unknown }) =>
    app.request(`/api/v1/${path}`, {
      method: init.method,
      headers: { authorization: `Bearer ${signTestToken({ roles: ['admin'] })}`, 'content-type': 'application/json', ...init.headers },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    })
  const { headers } = await call('memos/1', { method: 'GET' })
  proxy.reset()
  meanwhile = async () => {}
  // Another writer, straight to the server
  const other = async (statement: string) => {
    const client = new pg.Client({ connectionString: database.url })
    await client.connect()
    await client.query(statement)
    await client.end()
  }
  return { call, proxy, other, etag: headers.get('etag')! }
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

  it('updates a record without a version of its own in two round trips: a read, then the write', async () => {
    const { call, proxy } = await openApi(server())
    const updated = await call('memos/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'any version' } })
    expect(await updated.json()).toMatchObject({ title: 'any version' })
    expect(proxy.trips()).toBe(1)
    proxy.reset()
    const checked = await call('cards/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'renamed' } })
    expect(checked.status).toBe(200)
    expect(await checked.json()).toMatchObject({ id: 1, title: 'renamed' })
    expect(proxy.trips()).toBe(2)
  })

  it('updates a record a .validate() rule checks in two round trips, and refuses an invalid one after the read alone', async () => {
    const { call, proxy } = await openApi(server())
    const { headers } = await call('cards/1', { method: 'GET' })
    proxy.reset()
    expect((await call('cards/1', { method: 'PATCH', headers: { 'if-match': headers.get('etag')! }, body: { title: 'checked' } })).status).toBe(200)
    expect(proxy.trips()).toBe(2)
    proxy.reset()
    expect((await call('cards/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'invalid' } })).status).toBe(400)
    expect(proxy.trips()).toBe(1)
  })

  it('refuses an update the row filter rejects on the row as written in two round trips, and writes nothing', async () => {
    const { call, proxy } = await openApi(server())
    const refused = await call('cards/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'frozen' } })
    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({ detail: 'You may not leave in that state (update) this cards record' })
    expect(proxy.trips()).toBe(2)
    expect(await (await call('cards/1', { method: 'GET' })).json()).toMatchObject({ title: 'first' })
    // The connection the refused batch ran on writes again
    expect((await call('cards/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'thawed' } })).status).toBe(200)
  })

  it('refuses a create the row filter rejects in one round trip, and an update the record-level rule refuses after the read', async () => {
    const { call, proxy } = await openApi(server())
    expect((await call('cards', { method: 'POST', body: { title: 'frozen' } })).status).toBe(403)
    expect(proxy.trips()).toBe(1)
    proxy.reset()
    expect((await call('cards', { method: 'POST', body: { title: 'fresh' } })).status).toBe(201)
    expect(proxy.trips()).toBe(1)
    proxy.reset()
    expect((await call('cards/2', { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'opened' } })).status).toBe(403)
    expect(proxy.trips()).toBe(1)
    expect(await (await call('cards/2', { method: 'GET' })).json()).toMatchObject({ title: 'sealed' })
    // The refused create took identity 3, and committed nothing
    expect((await call('cards/3', { method: 'GET' })).status).toBe(404)
  })

  it('answers 409 to a write without a version of its own whose record changed after its read, and 412 to one with a version', async () => {
    const { call, other } = await openApi(server())
    meanwhile = () => other(`update cards set title = 'moved on', updated_at = clock_timestamp() where id = 1`)
    const raced = await call('cards/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'late' } })
    expect(raced.status).toBe(409)
    expect(await raced.json()).toMatchObject({ type: expect.stringContaining('changed-while-writing') })
    meanwhile = async () => {}
    const { headers } = await call('cards/1', { method: 'GET' })
    meanwhile = () => other(`update cards set title = 'moved again', updated_at = clock_timestamp() where id = 1`)
    expect((await call('cards/1', { method: 'PATCH', headers: { 'if-match': headers.get('etag')! }, body: { title: 'late' } })).status).toBe(412)
    meanwhile = async () => {}
    expect(await (await call('cards/1', { method: 'GET' })).json()).toMatchObject({ title: 'moved again' })
  })
}

describe.skipIf(!(await postgresTemplateReady('empty')))('API writes in one round trip on Postgres', () => {
  scenarios(() => serverUrl)
})

describe.skipIf(!(await postgresTemplateReady('empty')) || !(await poolerReachable()))('API writes in one round trip through PgBouncer', () => {
  scenarios(() => poolerUrl)
})
