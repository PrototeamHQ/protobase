import { sql, type Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { f, resource } from '@protobase/schema'
import { createAdmin, startJobs, subscription, type JobsRuntime, type SubscriptionEvent } from '@protobase/server'
import { captureSchemaSql, jobsSchemaSql } from '@protobase/server/internal/migrations'
import { serverReachable } from '../../scripts/test-db/templates'
import type { TestDatabase } from './capture-scenarios'
import { freshDeliveryDatabases } from './delivery-database'

// Workers poll and retry on real timers, which a busy machine stretches.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })

const notes = resource('notes')
  .table('notes')
  .fields({ id: f.integer().readOnly(), body: f.text() })
  .primaryKey((r) => r.id)
  .events((e) => e.crud())
  .history()

describe.skipIf(!(await serverReachable()))('a change that can never be dispatched, on Postgres', () => {
  const connect = freshDeliveryDatabases()
  let database: TestDatabase
  let db: Kysely<any>
  let runtime: JobsRuntime
  const created: SubscriptionEvent[] = []
  const logged: string[] = []
  const reported: unknown[] = []
  const errors: unknown[] = []

  beforeAll(async () => {
    database = await connect()
    db = database.db
    await database.exec(jobsSchemaSql())
    await database.exec('create table notes (id integer generated always as identity primary key, body text not null)')
    await database.exec(captureSchemaSql([notes.toModel()]))
    vi.spyOn(console, 'log').mockImplementation((line: string) => void logged.push(line))
    const admin = await createAdmin({
      resources: [notes],
      db,
      authenticate: () => ({ user: { id: 'u1', roles: ['admin'] } }),
      subscriptions: [subscription('created', { events: ['notes.created'], run: (event) => void created.push(event) })],
      options: { onUnhandledError: (error) => void reported.push(error) },
    })
    runtime = await startJobs({ db, jobs: admin.jobs, pollSeconds: 0.5, shutdownSeconds: 5, onError: (error) => errors.push(error) })
  })

  afterAll(async () => {
    await runtime?.stop()
    vi.restoreAllMocks()
    await database?.close()
    expect(errors).toEqual([])
  })

  const until = (check: () => unknown, timeout = 20_000) => vi.waitFor(check, { timeout, interval: 25 })
  const outboxSize = async () => Number((await sql<{ count: string }>`select count(*)::text as count from changes.outbox`.execute(db)).rows[0]!.count)
  const recorded = async () => (await sql<{ record_key: string }>`select record_key from changes.history order by id`.execute(db)).rows.map((row) => row.record_key)
  const createdKeys = () => created.map((event) => event.data.key).sort()

  it('dispatches a change whose history the database refuses on every try without it, delivering its events, and the others of its batch', async () => {
    // The history of note 2 is over a limit of the database, whichever batch writes it.
    await database.exec(`
      create function refuse_note_2() returns trigger language plpgsql as $$
      begin
        if new.record_key = '2' then
          raise exception 'value too large' using errcode = '54000';
        end if;
        return new;
      end $$;
      create trigger refuse_note_2 before insert on changes.history for each row execute function refuse_note_2();`)
    await sql`insert into notes (body) values ('one'), ('two'), ('three')`.execute(db)
    await until(async () => expect(await outboxSize()).toBe(0))
    expect(await recorded()).toEqual(['1', '3'])
    // Its events are queued in their place, without its history.
    await until(() => expect(createdKeys()).toEqual(['1', '2', '3']))
    expect(logged).toContainEqual(expect.stringMatching(/^change dispatched without its history: The change of notes 2 could not be written whole: value too large$/))
    expect(reported).toEqual([])
    await database.exec('drop trigger refuse_note_2 on changes.history')
  })

  it('reports and drops a change too large to keep as a job, and dispatches the next', async () => {
    // Its event is over a job's payload limit, and so is the change itself.
    await sql`insert into notes (body) values (${'x'.repeat(1024 * 1024 + 1)})`.execute(db)
    await sql`insert into notes (body) values ('five')`.execute(db)
    await until(() => expect(createdKeys()).toEqual(['1', '2', '3', '5']))
    await until(async () => expect(await outboxSize()).toBe(0))
    expect(await recorded()).toEqual(['1', '3', '5'])
    expect(reported).toHaveLength(1)
    expect((reported[0] as Error).message).toMatch(/^The change of notes 4 \(outbox row \d+\) could not be dispatched and was dropped: Job "webhooks\.deliver" has a payload of \d+ bytes as JSON, over the 1048576 a job may carry/)
  })
})
