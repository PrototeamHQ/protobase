import type pg from 'pg'
import { afterEach, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { poolerReachable, poolerUrl, serverUrl } from '../../scripts/test-db/templates'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { openRoundTripApi } from './round-trip-api'

const opened: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of opened.splice(0).reverse()) await close()
})

// What `folders`' update rule does once it has the parent's row, before the write: the race tests change the row here.
let meanwhile = async () => {}

const timestamps = { id: f.integer().readOnly(), title: f.text().filterable(), updated_at: f.timestamp().readOnly() }

// A row filter on update: checked in SQL alone
const shelves = resource('shelves').table('shelves').fields(timestamps).primaryKey((r) => r.id).access({ update: () => 'title != "locked"' })
const books = resource('books')
  .table('books')
  .fields({ ...timestamps, shelf_id: f.relation('shelves').optional() })
  .primaryKey((r) => r.id)
  .parent((r) => r.shelf_id, 'update')
// Seen only through a shelf the caller reads
const notes = resource('notes')
  .table('notes')
  .fields({ ...timestamps, shelf_id: f.relation('shelves') })
  .primaryKey((r) => r.id)
  .parent((r) => r.shelf_id, 'read')

// A record-level read rule that gives a filter, and an update rule, so an update reads first
const memos = resource('memos')
  .table('memos')
  .fields(timestamps)
  .primaryKey((r) => r.id)
  .access({
    read: async (_, memo) => ((memo as { title: string }).title === 'secret' ? false : 'title != "hidden"'),
    update: async (_, memo) => (memo as { title: string }).title !== 'sealed',
  })

// A record-level update rule: decided in code on the row as read, which its updated_at column guards
const folders = resource('folders')
  .table('folders')
  .fields(timestamps)
  .primaryKey((r) => r.id)
  .access({
    update: async (_, folder) => {
      // The record is read first: resolving the caller's access probes the rule for it, before any record
      if (folder!.title === 'sealed') return false
      await meanwhile()
      return true
    },
  })
const docs = resource('docs')
  .table('docs')
  .fields({ ...timestamps, folder_id: f.relation('folders').optional() })
  .primaryKey((r) => r.id)
  .parent((r) => r.folder_id, 'update')
// Two relations that may name one folder
const clips = resource('clips')
  .table('clips')
  .fields({ ...timestamps, folder_id: f.relation('folders'), archive_id: f.relation('folders') })
  .primaryKey((r) => r.id)
  .parent((r) => r.folder_id, 'update')
  .parent((r) => r.archive_id, 'update')

// A task never ranks above an open task it is blocked by
const tasks = resource('tasks')
  .table('tasks')
  .fields({ ...timestamps, status: f.text().filterable(), position: f.integer().sortable() })
  .primaryKey((r) => r.id)
  .position((r) => r.position, { after: { resource: 'task_dependencies', field: 'task_id', key: 'depends_on_id', filter: 'type = "blocked-by"', while: 'status != "done"' } })
const taskDependencies = resource('task_dependencies')
  .table('task_dependencies')
  .fields({ task_id: f.relation('tasks').filterable(), type: f.text().filterable(), depends_on_id: f.relation('tasks').filterable() })
  .primaryKey((r) => [r.task_id, r.type, r.depends_on_id])

const table = (name: string, columns = '') =>
  `create table ${name} (id integer generated always as identity primary key, title text not null, updated_at timestamptz not null default now()${columns});`

// d waits for b, and for c, which is done; a already ranks above b, which it waits for
const schema = `
  ${table('shelves')} insert into shelves (title) values ('open'), ('locked');
  ${table('books', ', shelf_id integer references shelves')} insert into books (title, shelf_id) values ('first', 1);
  ${table('folders')} insert into folders (title) values ('open'), ('sealed'), ('spare');
  ${table('docs', ', folder_id integer references folders')} insert into docs (title, folder_id) values ('first', 1);
  ${table('clips', ', folder_id integer not null references folders, archive_id integer not null references folders')}
  ${table('notes', ', shelf_id integer not null references shelves')} insert into notes (title, shelf_id) values ('first', 1);
  ${table('memos')} insert into memos (title) values ('first');
  ${table('tasks', ', status text not null, position integer not null')}
  insert into tasks (title, status, position) values ('a', 'open', 1), ('b', 'open', 2), ('c', 'done', 3), ('d', 'open', 4);
  create table task_dependencies (task_id integer not null references tasks (id), type text not null, depends_on_id integer not null references tasks (id), primary key (task_id, type, depends_on_id));
  insert into task_dependencies values (4, 'blocked-by', 2), (4, 'blocked-by', 3), (1, 'blocked-by', 2);
`

const openApi = async (server: string) => {
  const api = await openRoundTripApi(server, [shelves, books, notes, folders, docs, memos, clips, tasks, taskDependencies], schema, opened)
  api.proxy.reset()
  meanwhile = async () => {}
  const rows = async (statement: string) => {
    const connection = await api.client()
    return (await connection.query(statement)).rows
  }
  return { ...api, rows }
}

// Waits until a statement of the database waits on a lock another connection holds. `watcher` is outside a transaction:
// within one, Postgres shows the same snapshot of pg_stat_activity until it ends.
const blocked = async (watcher: pg.Client) => {
  for (let tries = 0; tries < 80; tries += 1) {
    const { rows } = await watcher.query(`select exists (select from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock') as waiting`)
    if (rows[0].waiting) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('No write waited on the lock')
}

const scenarios = (server: () => string) => {
  it('writes a record under a parent its rules check in SQL: a create in one round trip, an update or delete in two', async () => {
    const { call, proxy } = await openApi(server())
    expect((await call('books', { method: 'POST', body: { title: 'second', shelf_id: 1 } })).status).toBe(201)
    expect(proxy.trips()).toBe(1)
    proxy.reset()
    expect((await call('books/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'renamed' } })).status).toBe(200)
    expect(proxy.trips()).toBe(2)
    proxy.reset()
    expect((await call('books/2', { method: 'DELETE', headers: { 'if-match': '*' } })).status).toBe(204)
    expect(proxy.trips()).toBe(2)
  })

  it('refuses a create or move under a parent that refuses it, as before, and writes nothing', async () => {
    const { call, proxy, rows } = await openApi(server())
    const created = await call('books', { method: 'POST', body: { title: 'second', shelf_id: 2 } })
    expect(created.status).toBe(403)
    expect(await created.json()).toMatchObject({ detail: 'You may not create this books record' })
    expect(proxy.trips()).toBe(1)
    const moved = await call('books/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: { shelf_id: 2 } })
    expect(await moved.json()).toMatchObject({ detail: 'You may not update this books record' })
    const sealed = await call('docs', { method: 'POST', body: { title: 'second', folder_id: 2 } })
    expect(await sealed.json()).toMatchObject({ detail: 'You may not create this docs record' })
    expect(await rows('select title, shelf_id from books union all select title, folder_id from docs')).toEqual([{ title: 'first', shelf_id: 1 }, { title: 'first', shelf_id: 1 }])
  })

  it('writes a record under a parent a record-level rule decides on in two round trips: the read, then the write', async () => {
    const { call, proxy } = await openApi(server())
    expect((await call('docs', { method: 'POST', body: { title: 'second', folder_id: 1 } })).status).toBe(201)
    expect(proxy.trips()).toBe(2)
    proxy.reset()
    expect((await call('docs/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'renamed' } })).status).toBe(200)
    expect(proxy.trips()).toBe(2)
    proxy.reset()
    expect((await call('docs', { method: 'POST', body: { title: 'third', folder_id: 2 } })).status).toBe(403)
    expect(proxy.trips()).toBe(1)
  })

  it('does nothing at all for an update that changes nothing, under a parent that refuses updates too', async () => {
    const { call, other, rows } = await openApi(server())
    await other(`update shelves set title = 'locked' where id = 1`)
    expect((await call('books/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: {} })).status).toBe(200)
    expect(await rows('select title, shelf_id from books')).toEqual([{ title: 'first', shelf_id: 1 }])
  })

  it('answers an update that changes nothing under a read parent in one round trip, and one a read rule gives a filter in two', async () => {
    const { call, proxy } = await openApi(server())
    for (const [path, trips] of [['notes/1', 1], ['memos/1', 2]] as const) {
      proxy.reset()
      expect((await call(path, { method: 'PATCH', headers: { 'if-match': '*' }, body: {} })).status).toBe(200)
      expect(proxy.trips()).toBe(trips)
      // A change keeps its read and its write
      proxy.reset()
      expect((await call(path, { method: 'PATCH', headers: { 'if-match': '*' }, body: { title: 'renamed' } })).status).toBe(200)
      expect(proxy.trips()).toBe(2)
    }
  })

  it('writes a record whose two relations name one parent decided in code in two round trips', async () => {
    const { call, proxy } = await openApi(server())
    expect((await call('clips', { method: 'POST', body: { title: 'both', folder_id: 1, archive_id: 1 } })).status).toBe(201)
    expect(proxy.trips()).toBe(2)
  })

  it("decides again in a transaction on a parent decided in code that the write's own trigger changed", async () => {
    const { call, other, proxy, rows } = await openApi(server())
    await other(`create function touch_folder() returns trigger language plpgsql as $$ begin
        update folders set updated_at = clock_timestamp(), title = case when new.title = 'seal' then 'sealed' else title end where id = new.folder_id;
        return new; end $$;
      create trigger touch_folder after insert on docs for each row execute function touch_folder()`)
    proxy.reset()
    expect((await call('docs', { method: 'POST', body: { title: 'touch', folder_id: 1 } })).status).toBe(201)
    expect(proxy.trips()).toBeGreaterThan(2)
    expect((await call('docs', { method: 'POST', body: { title: 'seal', folder_id: 1 } })).status).toBe(403)
    expect(await rows('select title from docs order by id')).toEqual([{ title: 'first' }, { title: 'touch' }])
  })

  it('refuses a create under a parent another write deleted between the read and the write, and writes nothing', async () => {
    const { call, other, rows } = await openApi(server())
    meanwhile = () => other('delete from folders where id = 3')
    const raced = await call('docs', { method: 'POST', body: { title: 'second', folder_id: 3 } })
    expect(raced.status).toBe(409)
    expect(await raced.json()).toMatchObject({ type: expect.stringContaining('changed-while-writing') })
    expect(await rows('select title from docs')).toEqual([{ title: 'first' }])
  })

  it('refuses a child write a parent change it waited on refuses, never committing against the parent as it was', async () => {
    const { call, client, rows } = await openApi(server())
    const [holder, watcher] = [await client(), await client()]
    await holder.query(`begin; update shelves set title = 'locked', updated_at = clock_timestamp() where id = 1`)
    const book = call('books', { method: 'POST', body: { title: 'late', shelf_id: 1 } })
    await blocked(watcher)
    await holder.query('commit')
    expect((await book).status).toBe(403)
    await holder.query(`begin; update folders set title = 'sealed', updated_at = clock_timestamp() where id = 1`)
    const doc = call('docs', { method: 'POST', body: { title: 'late', folder_id: 1 } })
    await blocked(watcher)
    await holder.query('commit')
    expect((await doc).status).toBe(409)
    expect(await rows(`select title from books union all select title from docs`)).toEqual([{ title: 'first' }, { title: 'first' }])
  })

  it('refuses an update that ranks a task above an open task it waits for, as before, in two round trips', async () => {
    const { call, proxy, rows } = await openApi(server())
    const above = await call('tasks/4', { method: 'PATCH', headers: { 'if-match': '*' }, body: { position: 1 } })
    expect(above.status).toBe(409)
    expect(await above.json()).toMatchObject({ type: 'urn:protobase:problem:ranks-above-dependency', detail: 'tasks 4 cannot rank above 2, which it depends on', record: 4, dependsOn: 2 })
    expect(proxy.trips()).toBe(2)
    expect(await (await call('tasks/2', { method: 'PATCH', headers: { 'if-match': '*' }, body: { position: 5 } })).json()).toMatchObject({ record: 4, dependsOn: 2 })
    proxy.reset()
    // An order it did not break stays, and nothing depends on a new task yet
    expect((await call('tasks/1', { method: 'PATCH', headers: { 'if-match': '*' }, body: { position: 0 } })).status).toBe(200)
    expect(proxy.trips()).toBe(2)
    proxy.reset()
    expect((await call('tasks', { method: 'POST', body: { title: 'e', status: 'open', position: 0 } })).status).toBe(201)
    expect(proxy.trips()).toBe(1)
    expect(await rows('select title, position from tasks order by id')).toEqual([
      { title: 'a', position: 0 }, { title: 'b', position: 2 }, { title: 'c', position: 3 }, { title: 'd', position: 4 }, { title: 'e', position: 0 },
    ])
  })
}

describe.skipIf(!(await postgresTemplateReady('empty')))('API writes under parents and ranks in two round trips on Postgres', () => {
  scenarios(() => serverUrl)
})

describe.skipIf(!(await postgresTemplateReady('empty')) || !(await poolerReachable()))('API writes under parents and ranks in two round trips through PgBouncer', () => {
  scenarios(() => poolerUrl)
})
