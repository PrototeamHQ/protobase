import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { SyncRow } from '@protobase/schema'
import type { Registry } from '../registry'
import { idText, mapRow, valueAt, withoutId, type MappedRow } from './map-row'
import { dropUnlisted, keepProblems } from './problems'
import { matchRelations } from './relations'
import { sourceKeys } from './source-keys'
import { field, type Synced } from './synced'
import { insertRows, updateRows, writeEach, type Problem } from './write-rows'

const keysOf = ({ remote, table }: Synced, keys: readonly string[]) =>
  sql`(select v.${sql.id(remote)} from jsonb_populate_recordset(null::${table}, ${JSON.stringify(keys.map((key) => ({ [remote]: key })))}::jsonb) v)`

// A page's rows by id, those that do not fit their fields apart, and `ids`, all of these that the id's column can hold. Of a
// record listed twice the last counts, whether it fits or not.
const mapped = async (trx: Db, synced: Synced, registry: Registry, given: readonly SyncRow[]) => {
  const ones = given.map((row) => mapRow(synced, registry, row))
  const { keys, problems: unfit } = await sourceKeys(trx, synced, ones.map((one) => ('row' in one ? one.row.key : one.key)).filter((key) => key !== ''))
  const good = new Map<string, MappedRow>()
  const bad = new Map(unfit.map((one) => [one.remote_key, one.problem]))
  for (const one of ones) {
    if ('problem' in one) {
      const key = keys.get(one.key) ?? one.key
      good.delete(key)
      bad.set(key, one.problem)
      continue
    }
    const key = keys.get(one.row.key)
    if (key === undefined) continue
    bad.delete(key)
    good.set(key, { ...one.row, key })
  }
  return { rows: [...good.values()], problems: [...bad].map(([remote_key, problem]) => ({ remote_key, problem })), ids: [...new Set(keys.values())] }
}

const without = (rows: readonly MappedRow[], problems: readonly Problem[]) => {
  const refused = new Set(problems.map((one) => one.remote_key))
  return rows.filter((row) => !refused.has(row.key))
}

// Keeps which relations of the rows and which ids wait, in place of what was kept of these ids before.
const keepNotes = async (trx: Db, synced: Synced, keys: readonly string[], rows: readonly MappedRow[], problems: readonly Problem[]) => {
  const { name } = synced
  await sql`delete from "sync"."unmatched" where "resource" = ${name} and "remote_key" = any(${keys})`.execute(trx)
  const kept = without(rows, problems).flatMap((row) => row.unmatched.map((one) => ({ remote_key: row.key, ...one })))
  if (kept.length > 0) await sql`insert into "sync"."unmatched" select ${name}, v.* from jsonb_to_recordset(${JSON.stringify(kept)}::jsonb) as v("remote_key" text, "field" text, "value" text, "several" boolean)`.execute(trx)
  await keepProblems(trx, synced, keys, problems)
}

// Marks the ids the source has while everything is read again, which the end of that read compares with ours.
const markSeen = (trx: Db, { name }: Synced, keys: readonly string[]) =>
  sql`insert into "sync"."seen" select ${name}, k from unnest(${[...new Set(keys)]}::text[]) k
    where exists (select 1 from "sync"."reads" where "resource" = ${name} and "read" = 'everything' and "rechecking") on conflict do nothing`.execute(trx)

// Takes the ids off the deleted ones, and brings back the records a soft delete of the source's kept.
const restoreRows = async (trx: Db, synced: Synced, keys: readonly string[]) => {
  const { softDelete } = synced.entry.model
  const { rows: back } = await sql<{ key: string }>`delete from "sync"."tombstones" where "resource" = ${synced.name} and "remote_key" = any(${keys}) returning "remote_key" as key`.execute(trx)
  if (softDelete === undefined || back.length === 0) return
  const at = sql.id(field(synced.entry, softDelete).column)
  await sql`update ${synced.table} t set ${at} = null where t.${sql.id(synced.remote)} in ${keysOf(synced, back.map((one) => one.key))} and t.${at} is not null`.execute(trx)
}

/**
 * Takes rows the source says changed: it is the truth, so every field that differs is written. A record it lists again
 * after a delete is back.
 */
export const takeChanged = async (trx: Db, synced: Synced, registry: Registry, given: readonly SyncRow[]) => {
  const { rows, problems } = await mapped(trx, synced, registry, given)
  const keys = [...rows.map((row) => row.key), ...problems.map((one) => one.remote_key)]
  if (keys.length === 0) return
  const unfit = await matchRelations(trx, synced, registry, rows)
  const refused = await writeEach(trx, without(rows, unfit), async (some) => {
    await restoreRows(trx, synced, some.map((row) => row.key))
    await updateRows(trx, synced, some)
    await insertRows(trx, synced, some)
  })
  await markSeen(trx, synced, keys)
  await keepNotes(trx, synced, keys, rows, [...problems, ...unfit, ...refused])
}

/** Takes a page of everything: only records that are neither here nor deleted, since the poll brings what changed. */
export const takeNew = async (trx: Db, synced: Synced, registry: Registry, given: readonly SyncRow[]) => {
  const { rows, problems, ids } = await mapped(trx, synced, registry, given)
  await markSeen(trx, synced, [...rows.map((row) => row.key), ...problems.map((one) => one.remote_key)])
  const { rows: known } = await sql<{ key: string }>`select t.${sql.id(synced.remote)}::text as key from ${synced.table} t where t.${sql.id(synced.remote)} in ${keysOf(synced, ids)}
    union select "remote_key" from "sync"."tombstones" where "resource" = ${synced.name} and "remote_key" = any(${ids})`.execute(trx)
  const skip = new Set(known.map((one) => one.key))
  const fresh = rows.filter((row) => !skip.has(row.key))
  const unread = problems.filter((one) => !skip.has(one.remote_key))
  if (fresh.length === 0 && unread.length === 0) return
  const unfit = await matchRelations(trx, synced, registry, fresh)
  const refused = await writeEach(trx, without(fresh, unfit), (some) => insertRows(trx, synced, some))
  await keepNotes(trx, synced, [...fresh.map((row) => row.key), ...unread.map((one) => one.remote_key)], fresh, [...unread, ...unfit, ...refused])
}

/** Deletes records the source deleted, and remembers their ids, so a page read before that brings none back. */
export const takeDeleted = async (trx: Db, synced: Synced, deleted: readonly string[]) => {
  if (deleted.length === 0) return
  const { softDelete } = synced.entry.model
  const { keys: known, problems: unfit } = await sourceKeys(trx, synced, deleted)
  const keys = [...new Set(known.values())]
  await sql`insert into "sync"."tombstones" select ${synced.name}, k from unnest(${keys}::text[]) k on conflict do nothing`.execute(trx)
  const problems = await writeEach(trx, keys.map((key) => ({ key })), async (some) => {
    const chosen = sql`t.${sql.id(synced.remote)} in ${keysOf(synced, some.map((one) => one.key))}`
    if (softDelete === undefined) return void (await sql`delete from ${synced.table} t where ${chosen}`.execute(trx))
    const at = sql.id(field(synced.entry, softDelete).column)
    await sql`update ${synced.table} t set ${at} = now() where ${chosen} and t.${at} is null`.execute(trx)
  })
  await keepNotes(trx, synced, [...keys, ...unfit.map((one) => one.remote_key)], [], [...unfit, ...problems])
}

/** Takes a page of what the source deleted. A row without an id deletes nothing and is kept among the problems. */
export const takeDeletes = async (trx: Db, synced: Synced, given: readonly SyncRow[]) => {
  const ids = given.map((row) => idText(valueAt(row, synced.sync.key.from)))
  await takeDeleted(trx, synced, ids.filter((id) => id !== undefined))
  if (!ids.includes(undefined)) return
  const { key, problem } = withoutId(synced)
  await keepNotes(trx, synced, [key], [], [{ remote_key: key, problem }])
}

/** The most of a resource reading everything again may delete, or one record: past it something is wrong with the answer, not the records. */
const deletedShare = 0.25

/**
 * Deletes the records the source no longer lists, once everything was read again. A list that lacks more than a quarter
 * of ours, such as of a token that lost its rights, deletes nothing, and the problem is given.
 */
export const takeUnseen = async (trx: Db, synced: Synced): Promise<string | undefined> => {
  const remote = sql.id(synced.remote)
  const { softDelete } = synced.entry.model
  const ours = sql`${synced.table} t where t.${remote} is not null and ${softDelete === undefined ? sql`true` : sql`t.${sql.id(field(synced.entry, softDelete).column)} is null`}`
  const { rows: [count] } = await sql<{ ours: number }>`select count(*)::int as ours from ${ours}`.execute(trx)
  const { rows: gone } = await sql<{ key: string }>`select t.${remote}::text as key from ${ours}
    and not exists (select 1 from "sync"."seen" s where s."resource" = ${synced.name} and s."remote_key" = t.${remote}::text)`.execute(trx)
  if (gone.length > 1 && gone.length > count!.ours * deletedShare) return `The source no longer lists ${gone.length} of ${count!.ours} records, so none was deleted`
  const keys = gone.map((one) => one.key)
  await takeDeleted(trx, synced, keys)
  await dropUnlisted(trx, synced, keys)
  await sql`delete from "sync"."seen" where "resource" = ${synced.name}`.execute(trx)
  return
}
