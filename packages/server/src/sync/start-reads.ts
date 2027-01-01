import { createHash } from 'node:crypto'
import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { tableSql } from '../changes/capture-sql'
import { recheckMs } from './overlap'
import type { Reading } from './reads'
import { lockSynced, type Synced } from './synced'

/**
 * Keeps where the resource's reads are, from before the first one, so that failing is kept too. One that is added to a
 * sync that runs, such as a list of deletes, starts at the first moment there ever was.
 */
export const keepReads = async (db: Db, { name, sync }: Synced) => {
  await sql`with one as (insert into "sync"."sources" ("name") values (${sync.source.name}) on conflict do nothing), two as (insert into "sync"."resources" ("resource", "source") values (${name}, ${sync.source.name}) on conflict do nothing)
    insert into "sync"."reads" ("resource", "read", "since") select ${name}, r, (select 'epoch'::timestamptz from "sync"."resources" where "resource" = ${name} and "shape" is not null) from unnest(${['everything', 'changed', ...(sync.deleted ? ['deleted'] : [])]}::text[]) r on conflict do nothing`.execute(db)
}

/**
 * Forgets what fails of a read the sync does not do any more, as nothing would ever find that it works again: a list of
 * deletes that was taken out, and a recheck that ended, of a sync that rechecks no more.
 */
export const forgetReads = async (db: Db, { name, sync }: Synced) => {
  if (!sync.deleted) await sql`delete from "sync"."reads" where "resource" = ${name} and "read" = 'deleted'`.execute(db)
  if (sync.recheck === undefined) await sql`update "sync"."reads" set "error" = null, "cause" = null, "failed_at" = null where "resource" = ${name} and "read" = 'everything' and "done_at" is not null and "failed_at" is not null`.execute(db)
}

// What the map does, so a changed one is noticed: a rule in code counts by its text.
const shapeOf = ({ sync }: Synced) =>
  createHash('sha256').update(JSON.stringify([sync.path, sync.key, sync.map], (_key, value: unknown) => (typeof value === 'function' ? String(value) : value))).digest('hex').slice(0, 16)

// Without one a record could come in twice, and each page would read the whole table.
const checkKeyIndex = async (db: Db, { name, entry, remote, sync }: Synced) => {
  const { rows } = await sql`select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
    where i.indrelid = to_regclass(${tableSql(entry.model)}) and i.indisunique and i.indisvalid and i.indpred is null and i.indnkeyatts = 1 and a.attname = ${remote}`.execute(db)
  if (rows.length === 0) throw new Error(`Resource "${name}": its sync keeps the source's id in "${sync.key.into}", which needs a unique index`)
}

/**
 * Starts the resource's reads the first time: the poll starts at the source's own clock, before the first page of
 * everything is asked for, so what changes while everything is read is the poll's. A map that changed has the poll
 * start over from the first change there ever was, as only the poll writes over records that are here. What waited for a
 * related record goes, as the old map looked it up, and comes back as the new one does.
 */
export const prepareReads = async ({ db, client, signal }: Reading, synced: Synced) => {
  const { name, sync } = synced
  const shape = shapeOf(synced)
  const { rows: [had] } = await sql<{ shape: string | null }>`select "shape" from "sync"."resources" where "resource" = ${name}`.execute(db)
  if (had!.shape === shape) return
  await checkKeyIndex(db, synced)
  const first = had!.shape === null ? await client.read(sync.path, sync.changed({ since: new Date(), skip: 0 }), signal) : undefined
  await db.transaction().execute(async (trx) => {
    await lockSynced(trx, synced)
    await sql`update "sync"."resources" set "shape" = ${shape} where "resource" = ${name}`.execute(trx)
    if (first) return void (await sql`update "sync"."reads" set "since" = ${first.at} where "resource" = ${name} and "since" is null`.execute(trx))
    await sql`delete from "sync"."unmatched" where "resource" = ${name}`.execute(trx)
    await sql`update "sync"."reads" set "since" = 'epoch', "cursor" = null, "last" = null, "skip" = 0, "repeats" = 0, "started_at" = null where "resource" = ${name} and "read" = 'changed'`.execute(trx)
  })
}

/** Starts reading everything again when it is time to; whether everything is being read. */
export const everythingDue = async (db: Db, synced: Synced) => {
  const { name } = synced
  const recheck = recheckMs(synced)
  const { rows: [read] } = await sql<{ since: Date | null; done_at: Date | null }>`select "since", "done_at" from "sync"."reads" where "resource" = ${name} and "read" = 'everything'`.execute(db)
  if (!read?.since) return false
  if (!read.done_at) return true
  if (recheck === undefined || Date.now() - read.done_at.getTime() < recheck) return false
  await db.transaction().execute(async (trx) => {
    await lockSynced(trx, synced)
    await sql`delete from "sync"."seen" where "resource" = ${name}`.execute(trx)
    await sql`update "sync"."reads" set "done_at" = null, "rechecking" = true, "cursor" = null, "last" = null, "skip" = 0, "repeats" = 0, "started_at" = null where "resource" = ${name} and "read" = 'everything'`.execute(trx)
  })
  return true
}
