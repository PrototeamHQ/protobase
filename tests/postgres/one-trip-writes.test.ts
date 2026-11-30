import { afterEach, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { poolerReachable, poolerUrl, serverUrl } from '../../scripts/test-db/templates'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { openRoundTripApi } from './round-trip-api'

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

// What `cards`' update and delete rules do once it has the stored record, before the write: the race tests change the row here.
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
    delete: async (_, card) => {
      if (card!.title === 'sealed') return false
      await meanwhile()
      return 'title != "frozen"'
    },
  })

const schema = `
  create table memos (id integer generated always as identity primary key, title text not null, updated_at timestamptz not null default now(), parent_id integer references memos);
  insert into memos (title) values ('first');
  update memos set parent_id = 1;
  create table notes (id integer generated always as identity primary key, title text not null);
  create table cards (id integer generated always as identity primary key, title text not null, updated_at timestamptz not null default now());
  insert into cards (title) values ('first'), ('sealed');
`

// The API over a fresh database, with the ETag of the first memo, read before the round trips count.
const openApi = async (server: string) => {
  const api = await openRoundTripApi(server, [memos, notes, cards], schema, opened)
  const { headers } = await api.call('memos/1', { method: 'GET' })
  api.proxy.reset()
  meanwhile = async () => {}
  return { ...api, etag: headers.get('etag')! }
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

  it('answers 404 to an update or delete whose record is deleted after its read, and 403 to an unchanged record the rule refuses', async () => {
    const { call, other } = await openApi(server())
    const create = async () => (await (await call('cards', { method: 'POST', body: { title: 'fresh' } })).json()).id as number
    const [gone, kept] = [await create(), await create()]
    meanwhile = () => other(`delete from cards where id = 1`)
    expect((await call('cards/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'late' } })).status).toBe(404)
    meanwhile = () => other(`delete from cards where id = ${gone}`)
    expect((await call(`cards/${gone}`, { method: 'DELETE' })).status).toBe(404)
    meanwhile = async () => {}
    await other(`update cards set title = 'frozen' where id = ${kept}`)
    expect((await call(`cards/${kept}`, { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'thawed' } })).status).toBe(403)
    expect((await call(`cards/${kept}`, { method: 'DELETE' })).status).toBe(403)
    // Changed after its read into a record the rule refuses: the write finds it no longer as read
    await other(`update cards set title = 'fresh' where id = ${kept}`)
    meanwhile = () => other(`update cards set title = 'frozen', updated_at = clock_timestamp() where id = ${kept}`)
    expect((await call(`cards/${kept}`, { method: 'DELETE' })).status).toBe(409)
  })
}

describe.skipIf(!(await postgresTemplateReady('empty')))('API writes in one round trip on Postgres', () => {
  scenarios(() => serverUrl)
})

describe.skipIf(!(await postgresTemplateReady('empty')) || !(await poolerReachable()))('API writes in one round trip through PgBouncer', () => {
  scenarios(() => poolerUrl)
})
