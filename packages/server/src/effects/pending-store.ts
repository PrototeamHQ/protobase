import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { Row } from '../types'
import { effectsSchema } from './effects-sql'
import type { PendingChange } from './pending-changes'

const pending = sql.raw(`"${effectsSchema}"."pending"`)
const dead = sql.raw(`"${effectsSchema}"."dead"`)

/** The wait before the first retry of a change, doubling with each one, and its ceiling. */
const retryDelay = sql.raw(`interval '2 seconds'`)
const maxRetryDelay = sql.raw(`interval '1 hour'`)

/**
 * Takes changes in, one statement for them all: a record without a pending change gets one, and one with a pending
 * change keeps its `before`, what the effect last acted on, and takes the newer `after`. A change older than the one
 * kept is dropped, so one delivered again or late changes nothing. A record that ends where the effect never acted,
 * such as one inserted and deleted before it ran, has nothing left to do, unless a run holds it.
 */
export const takePending = async (db: Db, changes: readonly PendingChange[]) => {
  if (changes.length === 0) return
  await sql`insert into ${pending} ("effect", "key", "before", "after", "sequence")
    select r."effect", r."key", r."before", r."after", r."sequence" from jsonb_to_recordset(${JSON.stringify(changes)}::jsonb) as r("effect" text, "key" text, "before" jsonb, "after" jsonb, "sequence" bigint)
    on conflict ("effect", "key") do update set "after" = excluded."after", "sequence" = excluded."sequence" where ${pending}."sequence" < excluded."sequence"`.execute(db)
  await sql`delete from ${pending} p using unnest(${changes.map((change) => change.effect)}::text[], ${changes.map((change) => change.key)}::text[]) as r("effect", "key")
    where p."effect" = r."effect" and p."key" = r."key" and p."before" is null and p."after" is null and (p."claimed_until" is null or p."claimed_until" < now())`.execute(db)
}

/** A pending change a run holds. */
export type ClaimedChange = { key: string; before: Row | null; after: Row | null; sequence: string; attempts: number }

/**
 * Holds up to `limit` of the effect's due changes for `seconds`, those not tried yet or, with `retries`, those that
 * failed before, oldest first. A change another run holds is skipped; one whose run ended without letting it go, as a
 * worker that died, is due again once its hold ends.
 */
export const claimPending = async (db: Db, effect: string, { retries, limit, seconds }: { retries: boolean; limit: number; seconds: number }): Promise<ClaimedChange[]> => {
  const { rows } = await sql<ClaimedChange>`update ${pending} p set "claimed_until" = now() + make_interval(secs => ${seconds})
    from (select "key" from ${pending} where "effect" = ${effect} and "next_at" <= now() and ("claimed_until" is null or "claimed_until" < now())
      and ${retries ? sql`"attempts" > 0` : sql`"attempts" = 0`} order by "sequence" limit ${limit} for update skip locked) as due
    where p."effect" = ${effect} and p."key" = due."key"
    returning p."key", p."before", p."after", p."sequence"::text as sequence, p."attempts"`.execute(db)
  return rows.sort((a, b) => (BigInt(a.sequence) < BigInt(b.sequence) ? -1 : 1))
}

/** A change a run brought in step: `before` is what it acted on, the record a change since then leaves pending. */
export type Settled = { key: string; sequence: string; before: Row | null }

/**
 * Lets go of the changes a run brought in step: those that did not change meanwhile are done; one that did stays
 * pending, from what the run acted on, and is due at once. Returns how many stay.
 */
export const settlePending = async (db: Db, effect: string, settled: readonly Settled[]) => {
  if (settled.length === 0) return 0
  const recordset = sql`jsonb_to_recordset(${JSON.stringify(settled)}::jsonb) as r("key" text, "sequence" bigint, "before" jsonb)`
  await sql`delete from ${pending} p using ${recordset} where p."effect" = ${effect} and p."key" = r."key" and p."sequence" = r."sequence"`.execute(db)
  const { rows } = await sql<{ key: string }>`update ${pending} p set "before" = r."before", "attempts" = 0, "error" = null, "next_at" = now(), "claimed_until" = null
    from ${recordset} where p."effect" = ${effect} and p."key" = r."key" returning p."key"`.execute(db)
  await sql`delete from ${pending} where "effect" = ${effect} and "key" = any(${rows.map((row) => row.key)}::text[]) and "before" is null and "after" is null`.execute(db)
  return rows.length
}

/** A change a run could not bring in step, and why. */
export type Failed = { key: string; error: string }

/**
 * Lets go of the changes a run failed: each waits for its retry, doubling from 2 seconds up to an hour, and one that
 * used up `maxAttempts` becomes a dead letter, in place of an earlier dead letter of its record. Returns when each
 * change that waits is due.
 */
export const failPending = async (db: Db, effect: string, failed: readonly Failed[], maxAttempts: number) => {
  if (failed.length === 0) return []
  const { rows } = await sql<{ key: string; next_at: Date; attempts: number }>`update ${pending} p set "attempts" = p."attempts" + 1, "error" = r."error", "claimed_until" = null,
      "next_at" = now() + least(${maxRetryDelay}, ${retryDelay} * power(2, p."attempts"))
    from jsonb_to_recordset(${JSON.stringify(failed)}::jsonb) as r("key" text, "error" text) where p."effect" = ${effect} and p."key" = r."key"
    returning p."key", p."next_at", p."attempts"`.execute(db)
  await sql`with gone as (delete from ${pending} where "effect" = ${effect} and "key" = any(${failed.map((one) => one.key)}::text[]) and "attempts" >= ${maxAttempts}
      returning "effect", "key", "before", "after", "sequence", "attempts", "error")
    insert into ${dead} ("effect", "key", "before", "after", "sequence", "attempts", "error") select * from gone
    on conflict ("effect", "key") do update set "before" = excluded."before", "after" = excluded."after", "sequence" = excluded."sequence", "attempts" = excluded."attempts",
      "error" = excluded."error", "failed_at" = now()`.execute(db)
  return rows.filter((row) => row.attempts < maxAttempts).map((row) => ({ key: row.key, at: row.next_at }))
}
