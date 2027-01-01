import { sql } from 'kysely'
import type { Db } from '@protobase/query'

/** What the log keeps: that a source stopped and works again, and a row that could not be taken. */
export const syncEvents = ['stopped', 'recovered', 'not_taken'] as const
export type SyncEvent = (typeof syncEvents)[number]

/** What is told of an event: the resource it was met on, the source's id of the row it is about, and why. */
export type Logged = { resource?: string; remote_key?: string; reason?: string }

export const logEvents = async (trx: Db, source: string, event: SyncEvent, rows: readonly Logged[]) => {
  if (rows.length === 0) return
  await sql`insert into "sync"."log" ("source", "event", "resource", "remote_key", "reason")
    select ${source}, ${event}, v.* from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as v("resource" text, "remote_key" text, "reason" text)`.execute(trx)
}
