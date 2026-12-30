import { randomBytes } from 'node:crypto'
import { Kysely, sql } from 'kysely'
import pg from 'pg'
import { afterEach, describe, expect, it } from 'vitest'
import { batchEachQuery, batchTransaction } from '@protobase/query'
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

// The app's pool of one connection and driver on a fresh database, reached at `server` through a proxy that counts
// round trips from after the login. A request's `role` reads notes as the user its claims name, by a row policy.
const openApp = async (server: string) => {
  const database = await openPostgresDatabase('empty')
  opened.push(database.close)
  const role = `notes_reader_${randomBytes(4).toString('hex')}`
  await database.exec(`
    create table notes (id integer primary key, owner text not null);
    insert into notes values (1, 'ann'), (2, 'bob');
    alter table notes enable row level security;
    create role ${role} nologin;
    grant ${role} to current_user;
    grant select on notes to ${role};
    create policy own on notes to ${role} using (owner = current_setting('request.jwt.claim.sub', true));
    create table tallies (id integer primary key);
  `)
  opened.push(() => database.exec(`drop owned by ${role}; drop role ${role}`))
  const proxy = await openRoundTripProxy(databaseUrl(new URL(database.url).pathname.slice(1), server))
  opened.push(proxy.close)
  const db = new Kysely<any>({ dialect: appDialect(appPool(pg, proxy.url, 1)) })
  opened.push(() => db.destroy())
  await sql`select 1`.execute(db)
  proxy.reset()
  return { db, proxy, role }
}

const tasks = resource('tasks').table('tasks').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id)

// The API over a fresh database, reached at `server` through a proxy that counts round trips from after a first list
// and read, which read what the app keeps for the process, such as the table's indexes.
const openApi = async (server: string) => {
  const database = await openPostgresDatabase('empty')
  opened.push(database.close)
  await database.exec(`
    create table tasks (id integer generated always as identity primary key, title text not null);
    insert into tasks (title) values ('first'), ('second');
  `)
  const proxy = await openRoundTripProxy(databaseUrl(new URL(database.url).pathname.slice(1), server))
  opened.push(proxy.close)
  const db = new Kysely<any>({ dialect: appDialect(appPool(pg, proxy.url, 1)) })
  opened.push(() => db.destroy())
  const app = await createAdmin({ resources: [tasks], db, authenticate: testAuthenticator })
  const get = (path: string) => app.request(`/api/v1/${path}`, { headers: { authorization: `Bearer ${signTestToken({ roles: ['admin'] })}` } })
  await get('tasks')
  await get('tasks/1')
  proxy.reset()
  return { get, proxy }
}

const scenarios = (server: () => string) => {
  it('lists a page with its estimate and its exact count in one round trip', async () => {
    const { get, proxy } = await openApi(server())
    const listed = await get('tasks?count=exact')
    expect(await listed.json()).toMatchObject({ items: [{ id: 1, title: 'first' }, { id: 2, title: 'second' }], total_size: 2 })
    expect(proxy.trips()).toBe(1)
  })

  it('reads a record in one round trip', async () => {
    const { get, proxy } = await openApi(server())
    expect(await (await get('tasks/1')).json()).toMatchObject({ id: 1, title: 'first' })
    expect(proxy.trips()).toBe(1)
  })

  it('sends a read, its read-only begin, timeout and claims in one round trip, and the policy sees the user', async () => {
    const { db, proxy, role } = await openApp(server())
    const read = await batchEachQuery(db, { readOnly: true, timeoutMs: 1000, settings: { role, 'request.jwt.claim.sub': 'ann' } }, (trx) => trx.selectFrom('notes').select('id').execute())
    expect(read).toEqual([{ id: 1 }])
    expect(proxy.trips()).toBe(1)
  })

  it("sends a read's queries made at once in one round trip, each its own transaction", async () => {
    const { db, proxy } = await openApp(server())
    const [notes, tallies] = await batchEachQuery(db, { readOnly: true, timeoutMs: 1000 }, (trx) => Promise.all([trx.selectFrom('notes').select('id').execute(), trx.selectFrom('tallies').select('id').execute()]))
    expect([notes, tallies]).toEqual([[{ id: 1 }, { id: 2 }], []])
    expect(proxy.trips()).toBe(1)
  })

  it('sends a batch of query builders in one round trip, with a result per query', async () => {
    const { db, proxy } = await openApp(server())
    const [inserted, read] = await batchTransaction(db, (q) => [q.insertInto('tallies').values({ id: 1 }), q.selectFrom('tallies').select('id')], { readOnly: false, timeoutMs: 1000 })
    expect(inserted.numAffectedRows).toBe(1n)
    expect(read.rows).toEqual([{ id: 1 }])
    expect(proxy.trips()).toBe(1)
  })

  it('rolls the whole batch back when one query fails, and the connection keeps none of its settings', async () => {
    const { db } = await openApp(server())
    await batchTransaction(db, [db.insertInto('tallies').values({ id: 1 })], { readOnly: false })
    const failed = batchTransaction(db, [db.insertInto('tallies').values({ id: 2 }), db.insertInto('tallies').values({ id: 1 })], { readOnly: false, timeoutMs: 1234, settings: { 'request.jwt.claim.sub': 'ann' } })
    await expect(failed).rejects.toMatchObject({ code: '23505' })
    expect(await db.selectFrom('tallies').select('id').execute()).toEqual([{ id: 1 }])
    const left = await sql<{ timeout: string; sub: string | null }>`select current_setting('statement_timeout') as timeout, current_setting('request.jwt.claim.sub', true) as sub`.execute(db)
    expect(left.rows[0]!.timeout).not.toBe('1234ms')
    expect(left.rows[0]!.sub ?? '').toBe('')
  })

  it("stops a query of a read past the batch's statement timeout", async () => {
    const { db } = await openApp(server())
    await expect(batchEachQuery(db, { readOnly: true, timeoutMs: 100 }, (trx) => sql`select pg_sleep(1)`.execute(trx))).rejects.toMatchObject({ code: '57014' })
  })
}

describe.skipIf(!(await postgresTemplateReady('empty')))('one-round-trip batches on Postgres', () => {
  scenarios(() => serverUrl)
})

// Through PgBouncer in transaction mode as the cloud runs it: a batch holds a server connection only while it runs.
describe.skipIf(!(await postgresTemplateReady('empty')) || !(await poolerReachable()))('one-round-trip batches through PgBouncer', () => {
  scenarios(() => poolerUrl)
})
