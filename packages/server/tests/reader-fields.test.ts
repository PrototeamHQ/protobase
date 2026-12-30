import { Kysely, sql } from 'kysely'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { f, resource, view, type ReaderCompute } from '@protobase/schema'
import { createAdmin } from '../src/index'
import { signTestToken, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

// Tasks know whether they are the reader's favourites, from one read of the favourites per page, and whether the reader
// owns them, from the owner field only a "lead" may read. Conversations are titled after their other members.

let favoriteReads = 0
const isFavorite: ReaderCompute<boolean> = async (records, { caller, db }) => {
  favoriteReads += 1
  const ids = records.map((record) => record.id as number)
  const { rows } = await sql<{ task_id: number }>`select task_id from favorites where user_id = ${caller.id} and task_id in (${sql.join(ids)})`.execute(db)
  const favorites = new Set(rows.map((row) => row.task_id))
  return ids.map((id) => favorites.has(id))
}

const tasks = resource('tasks')
  .table('tasks')
  .fields({
    id: f.integer().filterable().sortable(),
    title: f.text(),
    owner_id: f.text().access({ read: (ctx) => (ctx.user!.roles as string[]).includes('lead') }),
  })
  .primaryKey((r) => r.id)
  .reader('is_favorite', { field: f.boolean(), reads: (r) => [r.id], compute: isFavorite })
  .reader('is_mine', { field: f.boolean(), reads: (r) => [r.owner_id], compute: (records, { caller }) => records.map((record) => record.owner_id === caller.id) })

const conversations = resource('conversations')
  .table('conversations')
  .fields({ id: f.integer().filterable().sortable(), member_ids: f.json() })
  .primaryKey((r) => r.id)

let pg: SnapshotDb
let db: Kysely<any>
let app: Awaited<ReturnType<typeof createAdmin>>
beforeAll(async () => {
  pg = await openSnapshotDb('empty')
  await pg.exec(`
    create table tasks (id integer primary key, title text not null, owner_id text not null default 'u1');
    create table favorites (user_id text not null, task_id integer not null references tasks, primary key (user_id, task_id));
    create table conversations (id integer primary key, member_ids jsonb not null);
    insert into tasks values (1, 'Plan', 'u1'), (2, 'Build', 'u2'), (3, 'Ship', 'u1');
    insert into favorites values ('u1', 2), ('u1', 3), ('u2', 1);
    insert into conversations values (1, '["u1", "u2"]');
  `)
  db = new Kysely({ dialect: pg.dialect })
  const views = [
    view<typeof tasks>('tasks').titleFrom((r) => r.title).nav({ recent: { marks: { strong: 'is_favorite' } } }),
    view<typeof conversations>('conversations').titleFrom('members', (r) => [r.member_ids]),
  ]
  app = await createAdmin({ resources: [tasks, conversations], views, db, authenticate: testAuthenticator })
})
afterAll(async () => { await db.destroy() })
beforeEach(() => { favoriteReads = 0 })

const as = (sub: string, role = 'member') => ({ authorization: `Bearer ${signTestToken({ sub, roles: [role] })}`, 'content-type': 'application/json' })
const get = (path: string, sub = 'u1', role = 'member') => app.request(`/api/v1${path}`, { headers: as(sub, role) })
const page = async (path: string, sub = 'u1', role = 'member') => {
  const response = await get(path, sub, role)
  expect(response.status, await response.clone().text()).toBe(200)
  return (await response.json()).items as Record<string, unknown>[]
}
// The items' fields, without the version and permissions every item carries
const items = async (path: string, sub = 'u1', role = 'member') => (await page(path, sub, role)).map(({ etag: _etag, permissions: _permissions, ...fields }) => fields)

describe('a reader field', () => {
  it('is worked out for each caller once per page, and only when the read asks for it', async () => {
    expect(await items('/tasks?order_by=id&fields=id,is_favorite')).toEqual([{ id: 1, is_favorite: false }, { id: 2, is_favorite: true }, { id: 3, is_favorite: true }])
    expect(await items('/tasks?order_by=id&fields=title,is_favorite', 'u2')).toEqual([{ title: 'Plan', is_favorite: true }, { title: 'Build', is_favorite: false }, { title: 'Ship', is_favorite: false }])
    expect(favoriteReads).toBe(2)
    expect(await items('/tasks?order_by=id&fields=id,title')).toEqual([{ id: 1, title: 'Plan' }, { id: 2, title: 'Build' }, { id: 3, title: 'Ship' }])
    expect(favoriteReads).toBe(2)
  })

  it('comes with a record read alone and with a write, and leaves the ETag to the stored fields', async () => {
    const listed = await page('/tasks?filter=id = 2')
    const read = await get('/tasks/2')
    expect(await read.json()).toMatchObject({ id: 2, is_favorite: true })
    expect(read.headers.get('etag')).toBe(listed[0]!.etag)
    expect((await get('/tasks/2', 'u2')).headers.get('etag')).toBe(listed[0]!.etag)
    const updated = await app.request('/api/v1/tasks/2', { method: 'PATCH', headers: { ...as('u1'), 'if-match': read.headers.get('etag')! }, body: JSON.stringify({ title: 'Build it' }) })
    expect(updated.status, await updated.clone().text()).toBe(200)
    expect(await updated.json()).toMatchObject({ title: 'Build it', is_favorite: true })
    expect((await app.request('/api/v1/tasks/2', { method: 'PATCH', headers: { ...as('u1'), 'if-match': '*' }, body: JSON.stringify({ is_favorite: false }) })).status).toBe(400)
  })

  it('is worked out once for all the records of a resource a batch writes', async () => {
    const ops = [
      { op: 'update', resource: 'tasks', key: 1, data: { title: 'Plan it' }, etag: '*' },
      { op: 'update', resource: 'tasks', key: 3, data: { title: 'Ship it' }, etag: '*' },
    ]
    const answer = await app.request('/api/v1:batchWrite', { method: 'POST', headers: as('u1'), body: JSON.stringify({ ops }) })
    expect(answer.status, await answer.clone().text()).toBe(200)
    expect(((await answer.json()) as { results: Array<{ record: Record<string, unknown> }> }).results.map(({ record }) => [record.title, record.is_favorite])).toEqual([['Plan it', false], ['Ship it', true]])
    expect(favoriteReads).toBe(1)
  })

  it("points a later operation of a batch at no field the caller may not read", async () => {
    const ops = [
      // The owner comes from the column's default, which a member may not read
      { op: 'create', resource: 'tasks', ref: 'a', data: { id: 9, title: 'Mine' } },
      { op: 'create', resource: 'tasks', data: { id: 10, title: { $ref: 'a', field: 'owner_id' } } },
    ]
    const answer = await app.request('/api/v1:batchWrite', { method: 'POST', headers: as('u1'), body: JSON.stringify({ ops }) })
    expect(answer.status).toBe(400)
    expect(((await answer.json()) as { detail: string }).detail).toBe('"a" has no readable field "owner_id" to point at')
  })

  it('is no filter or sort key', async () => {
    expect((await get('/tasks?filter=is_favorite = true')).status).toBe(400)
    expect((await get('/tasks?order_by=is_favorite')).status).toBe(400)
  })

  it('is not there for a caller who cannot read a field it reads', async () => {
    expect(await items('/tasks?order_by=id&fields=id,is_mine', 'u1', 'lead')).toEqual([{ id: 1, is_mine: true }, { id: 2, is_mine: false }, { id: 3, is_mine: true }])
    expect((await get('/tasks?fields=id,is_mine')).status).toBe(400)
    const meta = await (await app.request('/api/meta', { headers: as('u1') })).json()
    const fields = meta.resources.find((model: { name: string }) => model.name === 'tasks').fields
    expect(fields.is_favorite).toMatchObject({ type: 'boolean', readOnly: true, nullable: true, reader: { reads: ['id'] } })
    expect(fields).not.toHaveProperty('is_mine')
  })
})

describe("a conversation's members title", () => {
  it('is the reader field the framework adds, empty in an app without organizations', async () => {
    expect(await items('/conversations?fields=id,member_ids_names')).toEqual([{ id: 1, member_ids_names: null }])
    const meta = await (await app.request('/api/meta', { headers: as('u1') })).json()
    expect(meta.views.find((one: { resource: string }) => one.resource === 'conversations').titleFrom).toEqual({ reader: 'member_ids_names', fields: ['member_ids_names'], members: 'member_ids' })
  })
})
