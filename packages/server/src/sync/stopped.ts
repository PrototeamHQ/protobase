import { sql } from 'kysely'
import type { SyncSource } from '@protobase/schema'
import type { SyncStopCause } from '@protobase/schema/internal'
import type { Reading } from './reads'
import { logEvents } from './sync-log'
import type { Synced } from './synced'

type Failing = { resource: string; error: string; cause: SyncStopCause }

/**
 * Brings whether a source counts as stopped in line with its reads, once a job is done with them: it is while one of
 * them fails. That it stopped is logged and told once, however many of its resources and polls meet it, and that it
 * works again is logged.
 */
export const noteStopped = async ({ db, tell }: Reading, source: SyncSource, resources: readonly Synced[]) => {
  const names = resources.map(({ name }) => name)
  const failing = sql<Failing>`select "resource", "error", coalesce("cause", 'other') as "cause" from "sync"."reads" where "resource" = any(${names}) and "failed_at" is not null order by "failed_at", "resource" limit 1`
  const { rows: [first] } = await failing.execute(db)
  const { rows: [known] } = await sql<{ stopped: boolean }>`select "stopped_at" is not null as stopped from "sync"."sources" where "name" = ${source.name}`.execute(db)
  if (known!.stopped === (first !== undefined)) return
  // Found before the transaction, as finding them inside it would need a second connection, which a job has not.
  const userIds = first ? await tell.whom(source) : []
  await db.transaction().execute(async (trx) => {
    const { rows } = await sql`update "sync"."sources" set "stopped_at" = ${first ? sql`now()` : null} where "name" = ${source.name} and ("stopped_at" is null) = ${first !== undefined} returning 1`.execute(trx)
    // Another job was first.
    if (rows.length === 0) return
    await logEvents(trx, source.name, first ? 'stopped' : 'recovered', [first ? { resource: first.resource, reason: first.error } : {}])
    if (first && userIds.length > 0) await tell.send(trx, userIds, source, { cause: first.cause, sends: resources.some(({ pushed }) => pushed.length > 0) })
  })
}
