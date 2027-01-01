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
 * works again is logged. A poll and a job that reads everything may both be here, so the reads are looked at with the
 * source held. Telling comes last, as it asks the app whom to tell: what goes wrong there fails the job, and the source
 * counts as stopped all the same.
 */
export const noteStopped = async ({ db, tell }: Reading, source: SyncSource, resources: readonly Synced[]) => {
  const names = resources.map(({ name }) => name)
  const stopped = await db.transaction().execute(async (trx) => {
    const { rows: [known] } = await sql<{ stopped: boolean }>`select "stopped_at" is not null as stopped from "sync"."sources" where "name" = ${source.name} for update`.execute(trx)
    const { rows: [first] } = await sql<Failing>`select "resource", "error", coalesce("cause", 'other') as "cause" from "sync"."reads" where "resource" = any(${names}) and "failed_at" is not null order by "failed_at", "resource" limit 1`.execute(trx)
    if (known!.stopped === (first !== undefined)) return
    await sql`update "sync"."sources" set "stopped_at" = ${first ? sql`now()` : null} where "name" = ${source.name}`.execute(trx)
    await logEvents(trx, source.name, first ? 'stopped' : 'recovered', [first ? { resource: first.resource, reason: first.error } : {}])
    return first
  })
  if (stopped) await tell(db, source, { cause: stopped.cause, sends: resources.some(({ pushed }) => pushed.length > 0) })
}
