import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { SyncStopCause } from '@protobase/schema/internal'
import { holdResources } from './holding'
import type { ReadName, Synced } from './synced'

/**
 * Keeps that and why a read of these resources fails, and since when. What changed in the source is not seen then, so
 * the changes made here wait, unless it is only everything that is not read again.
 */
export const fails = async (db: Db, resources: readonly Synced[], read: ReadName, { message, cause }: { message: string; cause: SyncStopCause }) => {
  if (read !== 'everything') await holdResources(db, resources)
  await sql`update "sync"."reads" set "error" = ${message}, "cause" = ${cause}, "failed_at" = coalesce("failed_at", now()) where "resource" = any(${resources.map(({ name }) => name)}) and "read" = ${read}`.execute(db)
}

/** A read worked again, which does not show that it no longer fails for the cause `but`. */
export const works = (trx: Db, { name }: Synced, read: ReadName, but?: SyncStopCause) =>
  sql`update "sync"."reads" set "error" = null, "cause" = null, "failed_at" = null where "resource" = ${name} and "read" = ${read} and "failed_at" is not null${but === undefined ? sql`` : sql` and "cause" is distinct from ${but}`}`.execute(trx)
