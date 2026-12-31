import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ReadName, Synced } from './synced'

/** Keeps that and why a read fails; whether it worked until now, so a source that is down is reported once, not at every poll. */
export const fails = async (db: Db, { name }: Synced, read: ReadName, message: string) => {
  const { rows } = await sql<{ first: boolean }>`update "sync"."reads" r set "error" = ${message}, "failed_at" = coalesce(r."failed_at", now())
    from (select "resource", "read", "failed_at" from "sync"."reads" where "resource" = ${name} and "read" = ${read} for update) was
    where r."resource" = was."resource" and r."read" = was."read" returning was."failed_at" is null as first`.execute(db)
  return rows[0]!.first
}

/** A read worked again. */
export const works = (trx: Db, { name }: Synced, read: ReadName) =>
  sql`update "sync"."reads" set "error" = null, "failed_at" = null where "resource" = ${name} and "read" = ${read} and "failed_at" is not null`.execute(trx)
