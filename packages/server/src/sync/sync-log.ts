import { sql, type RawBuilder } from 'kysely'
import type { Db } from '@protobase/query'
import type { Synced } from './synced'

/**
 * What the log keeps. Of a change made here on its way to the source: each time it was `sent`, whether it was `accepted`,
 * `refused` or `held` to be sent again, that both sides changed the field (`conflict`), whose value stayed (`kept_ours`,
 * `kept_theirs`), that the source had ours already (`same`) or has nothing against it any more (`over`), that it deleted
 * the record first (`lost`), that ours was typed back (`withdrawn`), and that its author hid what waits for them
 * (`ignored`). Of the source: a row that could not be taken, and that it stopped and works again.
 */
export const syncEvents = ['sent', 'accepted', 'refused', 'held', 'conflict', 'kept_ours', 'kept_theirs', 'same', 'over', 'lost', 'withdrawn', 'ignored', 'not_taken', 'stopped', 'recovered'] as const
export type SyncEvent = (typeof syncEvents)[number]

/** What is told of an event of the source: the resource it was met on, the source's id of the row it is about, and why. */
export type Logged = { resource?: string; remote_key?: string; reason?: string }

/** Logs events of the source, rather than of a change made here. */
export const logEvents = async (trx: Db, source: string, event: SyncEvent, rows: readonly Logged[]) => {
  if (rows.length === 0) return
  await sql`insert into "sync"."log" ("source", "event", "resource", "remote_key", "reason")
    select ${source}, ${event}, v.* from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as v("resource" text, "remote_key" text, "reason" text)`.execute(trx)
}

type Told = {
  /** Who did it, when not whoever made the change. */
  actor?: RawBuilder<unknown>
  /** What the source has instead, when the change does not keep it. */
  theirs?: RawBuilder<unknown>
  refusal?: RawBuilder<unknown>
  reason?: RawBuilder<unknown>
}

/** The statement that logs `event` for changes made here: `changes` is what follows `from`, with a row of `sync.pending` as `p`. */
export const logging = ({ name, sync }: Synced, event: SyncEvent | RawBuilder<unknown>, changes: RawBuilder<unknown>, { actor = sql`p."actor"`, theirs = sql`p."source_value"`, refusal = sql`null`, reason = sql`null` }: Told = {}) =>
  sql`insert into "sync"."log" ("source", "resource", "event", "record_key", "field", "change", "transaction", "attempt", "old_value", "new_value", "source_value", "actor", "refusal", "reason")
    select ${sync.source.name}, ${name}, ${event}, p."key", p."field", p."id", p."transaction", p."attempts", p."old_value", coalesce(p."sent_value", p."new_value"), ${theirs}, ${actor}, ${refusal}, ${reason} from ${changes}`
