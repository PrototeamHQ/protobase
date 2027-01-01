import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { overlapMs } from './overlap'
import { logging } from './sync-log'
import { keyValue, type Synced } from './synced'

/** Whether a resource has changes to send; one on its way counts, as the job that sends it may have died. */
export const hasWaiting = async (db: Db, { name }: Synced) =>
  (await sql`select 1 from "sync"."pending" where "resource" = ${name} and "state" in ('waiting', 'sending') limit 1`.execute(db)).rows.length > 0

/** Forgets the changes the source confirmed so long before `since` that a poll from then has shown them, or what came over them. */
export const forgetConfirmed = (db: Db, synced: Synced, since: Date) =>
  sql`delete from "sync"."pending" where "resource" = ${synced.name} and "state" = 'confirmed' and "confirmed_at" < ${new Date(since.getTime() - overlapMs(synced))}`.execute(db)

/** Drops the changes the app no longer sends back, which nobody could settle: of a field, or of records made here. */
export const dropUnsent = (db: Db, synced: Synced) =>
  sql`with p as (delete from "sync"."pending" where "resource" = ${synced.name} and (not "field" = any(${synced.pushed})
      or (${synced.sync.push?.create === undefined} and exists (select 1 from ${synced.table} t where t.${sql.id(synced.key)} = ${keyValue(synced, sql`"pending"."key"`)} and t.${sql.id(synced.remote)} is null))) returning *)
    ${logging(synced, 'withdrawn', sql`p where p."state" <> 'confirmed'`, { reason: sql`case when p."field" = any(${synced.pushed}) then 'The app no longer makes records there' else 'The app no longer sends this field' end` })}`.execute(db)

/** Has changes wait again that were on their way for longer than their request may take, as the process that sent them died. */
export const takeBackStuck = (db: Db, synced: Synced, timeoutMs: number) =>
  sql`with p as (update "sync"."pending" set "state" = 'waiting', "sent_value" = null where "resource" = ${synced.name} and "state" = 'sending' and "claimed_at" < now() - ${timeoutMs + 60_000}::float8 * interval '1 ms' returning *)
    ${logging(synced, 'held', sql`p`, { reason: sql`'The process that sent it ended before the answer'` })}`.execute(db)

/** When the next change is due; undefined when none waits. */
export const nextDue = async (db: Db, { name }: Synced) =>
  (await sql<{ at: Date | null }>`select min("next_at") as at from "sync"."pending" where "resource" = ${name} and "state" = 'waiting'`.execute(db)).rows[0]!.at ?? undefined
