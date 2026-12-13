import { sql, type Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { effect, f, resource, type Effect } from '@protobase/schema'
import { captureSchemaSql, createAdmin, jobsSchemaSql, startJobs, subscription, type JobsRuntime } from '@protobase/server'
import { serverReachable } from '../../scripts/test-db/templates'
import type { TestDatabase } from './capture-scenarios'
import { freshDeliveryDatabases } from './delivery-database'

// Workers poll and retry on real timers, which a busy machine stretches.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })

// An effect whose intake is one of the app's change hooks, which the dispatch runs in its transaction.
const synced: Effect = effect({
  name: 'item_sync',
  on: ['body'],
  run: async (changes) => changes.map(() => ({ ok: true, value: { synced: true } })),
})

const items = resource('items')
  .table('items')
  .fields({ id: f.integer().readOnly(), body: f.text(), synced: f.json().optional().readOnly().effect(synced) })
  .primaryKey((r) => r.id)
  .events((e) => e.crud())

describe.skipIf(!(await serverReachable()))('a change whose change hooks the database refuses on every try, on Postgres', () => {
  const connect = freshDeliveryDatabases()
  let database: TestDatabase
  let db: Kysely<any>
  let runtime: JobsRuntime
  const delivered: string[] = []
  const logged: string[] = []
  const errors: unknown[] = []

  beforeAll(async () => {
    database = await connect()
    db = database.db
    await database.exec(jobsSchemaSql())
    await database.exec('create table items (id integer generated always as identity primary key, body text not null, synced jsonb)')
    await database.exec(captureSchemaSql([items.toModel()]))
    vi.spyOn(console, 'log').mockImplementation((line: string) => void logged.push(line))
    const admin = createAdmin({
      resources: [items],
      db,
      authenticate: () => ({ user: { id: 'u1', roles: ['admin'] } }),
      subscriptions: [subscription('ordered', { events: ['items.created', 'items.updated'], ordered: true, run: (event) => void delivered.push(`${event.type} ${event.data.after?.body}`) })],
    })
    runtime = await startJobs({ db, jobs: admin.jobs, pollSeconds: 0.5, shutdownSeconds: 5, onError: (error) => errors.push(error) })
  })

  afterAll(async () => {
    await runtime?.stop()
    vi.restoreAllMocks()
    await database?.close()
    expect(errors).toEqual([])
  })

  const until = (check: () => unknown, timeout = 25_000) => vi.waitFor(check, { timeout, interval: 25 })
  const outboxSize = async () => Number((await sql<{ count: string }>`select count(*)::text as count from changes.outbox`.execute(db)).rows[0]!.count)
  // The record's change hooks queued on their own, in the order they run, by the body each change left.
  const hookJobs = async () =>
    (await sql<{ body: string; state: string }>`select data #>> '{change,after,body}' as body, state from jobs.job where name = 'webhooks.change-hooks' order by created_on, id`.execute(db)).rows.map((row) => `${row.body} ${row.state}`)
  const syncedBody = async () => (await sql<{ synced: unknown }>`select synced from items`.execute(db)).rows[0]?.synced

  it("delivers its events before the record's later change, and runs its hooks, then the later change's, once the cause is gone", async () => {
    // The effects intake of the record as first written is over a limit of the database, while `refused` holds a row.
    await database.exec(`
      create table refused (on_body text primary key);
      insert into refused values ('first');
      create function refuse_first() returns trigger language plpgsql as $$
      begin
        if exists (select 1 from refused where on_body = new.after ->> 'body') then
          raise exception 'value too large' using errcode = '54000';
        end if;
        return new;
      end $$;
      create trigger refuse_first before insert on effects.pending for each row execute function refuse_first();`)
    // Dispatched apart, as a batch's intake would fold the two changes of the record into one.
    await sql`insert into items (body) values ('first')`.execute(db)
    await until(async () => expect(await outboxSize()).toBe(0))
    await sql`update items set body = 'second'`.execute(db)
    await until(async () => expect(await outboxSize()).toBe(0))
    // Its events go out in their place, before the later change's, which waits for nothing.
    await until(() => expect(delivered.slice(0, 2)).toEqual(['items.created first', 'items.updated second']))
    expect(logged).toContainEqual(expect.stringMatching(/^change dispatched with its change hooks set aside \(webhooks\.change-hooks\): The change of items 1 could not be written whole: value too large$/))
    // Its hooks wait as a job of their own, and the later change's queue behind them, so the effect has run on neither.
    const [first, second] = await hookJobs()
    expect(first).not.toBe('first completed')
    expect(second).toBe('second created')
    expect(await syncedBody()).toBeNull()
    // Once the database takes them, they run in order, and the effect acts on the record as it is now.
    await database.exec('delete from refused')
    // The effect's own write is a later change of the record too, whose hooks queue behind theirs while they run.
    await until(async () => {
      const jobs = await hookJobs()
      expect(jobs.slice(0, 2)).toEqual(['first completed', 'second completed'])
      expect(jobs.filter((job) => !job.endsWith(' completed'))).toEqual([])
    })
    await until(async () => expect(await syncedBody()).toEqual({ synced: true }))
  })
})
