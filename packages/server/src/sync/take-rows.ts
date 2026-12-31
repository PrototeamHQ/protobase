import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { SyncRow } from '@protobase/schema'
import type { Registry } from '../registry'
import { mapRow, type MappedRow } from './map-row'
import { matchRelations, type Unmatched } from './relations'
import { field, type Synced } from './synced'
import { insertRows, updateRows, writeEach, type Problem } from './write-rows'

const keysOf = ({ remote, table }: Synced, keys: readonly string[]) =>
  sql`(select v.${sql.id(remote)} from jsonb_populate_recordset(null::${table}, ${JSON.stringify(keys.map((key) => ({ [remote]: key })))}::jsonb) v)`

// A page's rows by id, the last of one listed twice, with those that do not fit their fields apart.
const mapped = (synced: Synced, registry: Registry, rows: readonly SyncRow[]) => {
  const good = new Map<string, MappedRow>()
  const problems: Problem[] = []
  for (const row of rows) {
    const one = mapRow(synced, registry, row)
    if ('row' in one) good.set(one.row.key, one.row)
    else problems.push({ remote_key: one.key, problem: one.problem })
  }
  return { rows: [...good.values()], problems }
}

// Keeps which relations and rows of these ids wait, in place of what was kept of them before.
const keepNotes = async (trx: Db, { name }: Synced, keys: readonly string[], unmatched: readonly Unmatched[], problems: readonly Problem[]) => {
  await sql`with matched as (delete from "sync"."unmatched" where "resource" = ${name} and "remote_key" = any(${keys}))
    delete from "sync"."problems" where "resource" = ${name} and "remote_key" = any(${keys})`.execute(trx)
  const refused = new Set(problems.map((one) => one.remote_key))
  const kept = unmatched.filter((one) => !refused.has(one.remote_key))
  if (kept.length > 0) await sql`insert into "sync"."unmatched" select ${name}, v.* from jsonb_to_recordset(${JSON.stringify(kept)}::jsonb) as v("remote_key" text, "field" text, "value" text, "several" boolean)`.execute(trx)
  if (problems.length > 0) await sql`insert into "sync"."problems" ("resource", "remote_key", "problem") select ${name}, v.* from jsonb_to_recordset(${JSON.stringify(problems)}::jsonb) as v("remote_key" text, "problem" text) on conflict do nothing`.execute(trx)
}

// Marks the ids the source has while everything is read, which the end of that read compares with ours.
const markSeen = (trx: Db, { name }: Synced, keys: readonly string[]) =>
  sql`insert into "sync"."seen" select ${name}, k from unnest(${[...new Set(keys)]}::text[]) k
    where exists (select 1 from "sync"."reads" where "resource" = ${name} and "read" = 'everything' and "done_at" is null) on conflict do nothing`.execute(trx)

/**
 * Takes rows the source says changed: it is the truth, so every field that differs is written. A record it lists again
 * after a delete is back.
 */
export const takeChanged = async (trx: Db, synced: Synced, registry: Registry, given: readonly SyncRow[]) => {
  const { rows, problems } = mapped(synced, registry, given)
  const keys = [...rows.map((row) => row.key), ...problems.map((one) => one.remote_key)]
  if (keys.length === 0) return
  const unmatched = await matchRelations(trx, synced, registry, rows)
  await sql`delete from "sync"."tombstones" where "resource" = ${synced.name} and "remote_key" = any(${keys})`.execute(trx)
  const refused = await writeEach(trx, rows, async (some) => {
    await updateRows(trx, synced, some)
    await insertRows(trx, synced, some)
  })
  await markSeen(trx, synced, keys)
  await keepNotes(trx, synced, keys, unmatched, [...problems, ...refused])
}

/** Takes a page of everything: only records that are neither here nor deleted, since the poll brings what changed. */
export const takeNew = async (trx: Db, synced: Synced, registry: Registry, given: readonly SyncRow[]) => {
  const { rows, problems } = mapped(synced, registry, given)
  const keys = rows.map((row) => row.key)
  await markSeen(trx, synced, [...keys, ...problems.map((one) => one.remote_key)])
  const { rows: known } = await sql<{ key: string }>`select t.${sql.id(synced.remote)}::text as key from ${synced.table} t where t.${sql.id(synced.remote)} in ${keysOf(synced, keys)}
    union select "remote_key" from "sync"."tombstones" where "resource" = ${synced.name} and "remote_key" = any(${keys})`.execute(trx)
  const skip = new Set(known.map((one) => one.key))
  const fresh = rows.filter((row) => !skip.has(row.key))
  if (fresh.length === 0 && problems.length === 0) return
  const unmatched = await matchRelations(trx, synced, registry, fresh)
  const refused = await writeEach(trx, fresh, (some) => insertRows(trx, synced, some))
  await keepNotes(trx, synced, [...fresh.map((row) => row.key), ...problems.map((one) => one.remote_key)], unmatched, [...problems, ...refused])
}

/** Deletes records the source deleted, and remembers their ids, so a page read before that brings none back. */
export const takeDeleted = async (trx: Db, synced: Synced, deleted: readonly string[]) => {
  if (deleted.length === 0) return
  const { softDelete } = synced.entry.model
  const keys = [...new Set(deleted)]
  await sql`insert into "sync"."tombstones" select ${synced.name}, k from unnest(${keys}::text[]) k on conflict do nothing`.execute(trx)
  const problems = await writeEach(trx, keys.map((key) => ({ key })), async (some) => {
    const chosen = sql`t.${sql.id(synced.remote)} in ${keysOf(synced, some.map((one) => one.key))}`
    if (softDelete === undefined) return void (await sql`delete from ${synced.table} t where ${chosen}`.execute(trx))
    const at = sql.id(field(synced.entry, softDelete).column)
    await sql`update ${synced.table} t set ${at} = now() where ${chosen} and t.${at} is null`.execute(trx)
  })
  await keepNotes(trx, synced, keys, [], problems)
}

/** The most of a resource one read of everything may delete: past it something is wrong with the answer, not the records. */
const deletedShare = 0.25
const deletedAlways = 20

/**
 * Deletes the records the source no longer lists, once everything was read. A list that lacks more than a quarter of
 * ours, such as of a token that lost its rights, deletes nothing, and the problem is given.
 */
export const takeUnseen = async (trx: Db, synced: Synced): Promise<string | undefined> => {
  const remote = sql.id(synced.remote)
  const { softDelete } = synced.entry.model
  const ours = sql`${synced.table} t where t.${remote} is not null and ${softDelete === undefined ? sql`true` : sql`t.${sql.id(field(synced.entry, softDelete).column)} is null`}`
  const { rows: [count] } = await sql<{ ours: number }>`select count(*)::int as ours from ${ours}`.execute(trx)
  const { rows: gone } = await sql<{ key: string }>`select t.${remote}::text as key from ${ours}
    and not exists (select 1 from "sync"."seen" s where s."resource" = ${synced.name} and s."remote_key" = t.${remote}::text)`.execute(trx)
  if (gone.length > deletedAlways && gone.length > count!.ours * deletedShare) return `The source no longer lists ${gone.length} of ${count!.ours} records, so none was deleted`
  await takeDeleted(trx, synced, gone.map((one) => one.key))
  await sql`delete from "sync"."seen" where "resource" = ${synced.name}`.execute(trx)
  return undefined
}
