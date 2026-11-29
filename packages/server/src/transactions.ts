import { sql, type RawBuilder } from 'kysely'
import { batchEachQuery, batchTransaction, type Db } from '@protobase/query'
import type { EventActor } from '@protobase/schema'
import { actorPrefix, emitMessage } from './changes/logical-message'

/**
 * Sets `settings` for the rest of the open transaction and, given an `actor`, emits its `protobase_actor` message, so
 * the change stream knows who wrote the rows that follow: one statement, one round trip.
 */
export const applySettings = async (trx: Db, settings: Record<string, string>, actor?: EventActor) => {
  const parts = Object.entries(settings).map(([name, value]) => sql`set_config(${name}, ${value}, true)`)
  // Its answer, the message's WAL position, means nothing to the app and differs on every run, so the select keeps none of it.
  if (actor) parts.push(sql`${emitMessage(actorPrefix, JSON.stringify(actor))} is not null`)
  if (parts.length === 0) return
  await sql`select ${sql.join(parts)}`.execute(trx)
}

/** The select that emits `actor`'s message (see `applySettings`), for a batch, whose framing sets the settings. */
export const actorMessage = (actor: EventActor) => sql`select ${emitMessage(actorPrefix, JSON.stringify(actor))} is not null`

/**
 * One transaction whose statements Postgres cancels after `timeoutMs` (SET LOCAL statement_timeout), with `settings`
 * set for it as well and `actor`'s message emitted (see `applySettings`), all in one statement.
 */
export const writeTransaction = <T>(db: Db, timeoutMs: number, run: (trx: Db) => Promise<T>, settings: Record<string, string> = {}, actor?: EventActor) =>
  db.transaction().execute(async (trx) => {
    await applySettings(trx, { statement_timeout: String(timeoutMs), ...settings }, actor)
    return run(trx)
  })

/**
 * `statements` as one transaction in one round trip (`batchTransaction`), under `timeoutMs` and with `settings`: all
 * of them or none, with a result per statement.
 */
export const writeBatch = (db: Db, timeoutMs: number, statements: RawBuilder<unknown>[], settings: Record<string, string> = {}) =>
  batchTransaction(db, statements.map((statement) => ({ compile: () => statement.compile(db) })), { readOnly: false, timeoutMs, settings })

/**
 * Runs `run` with a database where every query is its own read-only transaction under `timeoutMs`, with `settings`,
 * sent in one round trip (`batchEachQuery`): Postgres refuses any write.
 */
export const readTransaction = <T>(db: Db, timeoutMs: number, run: (trx: Db) => Promise<T>, settings: Record<string, string> = {}) =>
  batchEachQuery(db, { readOnly: true, timeoutMs, settings }, run)

/** A read-only transaction whose statements all read one snapshot (REPEATABLE READ), cancelled after `timeoutMs` each. */
export const snapshotReadTransaction = <T>(db: Db, timeoutMs: number, run: (trx: Db) => Promise<T>) =>
  db
    .transaction()
    .setIsolationLevel('repeatable read')
    .setAccessMode('read only')
    .execute(async (trx) => {
      await sql`select set_config('statement_timeout', ${String(timeoutMs)}, true)`.execute(trx)
      return run(trx)
    })
