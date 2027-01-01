import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { SyncRow } from '@protobase/schema'
import type { Registry } from '../registry'
import { actAs, byUser } from './acting'
import { idText, mapRow, personIn, valueAt, withoutId, type MappedRow } from './map-row'
import type { People } from './people'
import { dropUnlisted, keepProblems } from './problems'
import { matchRelations } from './relations'
import { settlePending } from './settle-pending'
import { sourceKeys } from './source-keys'
import { logging } from './sync-log'
import { field, keysOf, type Synced } from './synced'
import { insertRows, readAsColumns, updateRows, writeEach, type Problem } from './write-rows'

/** What taking a page needs of the app: `changes` is the schema of the change capture, and `people` who changed the rows. */
export type Taking = { registry: Registry; changes: string; people: People }

// Writes the rows, each as the user who changed it in the source, and gives those the database refused.
const writeAs = async <Row extends { key: string; person?: string }>(trx: Db, synced: Synced, { changes, people }: Taking, rows: readonly Row[], write: (rows: readonly Row[]) => Promise<void>) => {
  const problems: Problem[] = []
  for (const [userId, theirs] of byUser(rows, people)) {
    await actAs(trx, synced, changes, userId)
    problems.push(...(await writeEach(trx, theirs, write)))
  }
  return problems
}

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

/** Marks the ids the source has while everything is read again, which the end of that read compares with ours. */
export const markSeen = (trx: Db, { name }: Synced, keys: readonly string[]) =>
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
 * Takes rows the source says changed, asked for at `requestedAt`: it is the truth, so every field that differs is
 * written, but for one with a change of ours that stays (`settlePending`). A record it lists again after a delete is
 * back.
 */
export const takeChanged = async (trx: Db, synced: Synced, taking: Taking, given: readonly SyncRow[], requestedAt: Date) => {
  const { rows, problems } = await mapped(trx, synced, taking.registry, given)
  const keys = [...rows.map((row) => row.key), ...problems.map((one) => one.remote_key)]
  if (keys.length === 0) return
  const unfit = await matchRelations(trx, synced, taking.registry, rows)
  if (synced.pushed.length > 0) {
    // Ours is compared with values of the columns, so a row that has one that is none is left out of that first.
    unfit.push(...(await writeEach(trx, without(rows, unfit), (some) => readAsColumns(trx, synced, some))))
  }
  const refused = await writeAs(trx, synced, taking, without(rows, unfit), async (some) => {
    // With the rows, so what becomes of ours is undone with a row that is refused.
    if (synced.pushed.length > 0) await settlePending(trx, synced, some, requestedAt)
    await restoreRows(trx, synced, some.map((row) => row.key))
    await updateRows(trx, synced, some)
    await insertRows(trx, synced, some)
  })
  const notTaken = new Set(refused.map((one) => one.remote_key))
  if (synced.pushed.length > 0 && notTaken.size > 0) await settlePending(trx, synced, rows.filter((row) => notTaken.has(row.key)), requestedAt, { refused: true })
  await markSeen(trx, synced, keys)
  await keepNotes(trx, synced, keys, rows, [...problems, ...unfit, ...refused])
}

/** Takes a page of everything: only records that are neither here nor deleted, since the poll brings what changed. */
export const takeNew = async (trx: Db, synced: Synced, taking: Taking, given: readonly SyncRow[]) => {
  const { rows, problems, ids } = await mapped(trx, synced, taking.registry, given)
  await markSeen(trx, synced, [...rows.map((row) => row.key), ...problems.map((one) => one.remote_key)])
  const { rows: known } = await sql<{ key: string }>`select t.${sql.id(synced.remote)}::text as key from ${synced.table} t where t.${sql.id(synced.remote)} in ${keysOf(synced, ids)}
    union select "remote_key" from "sync"."tombstones" where "resource" = ${synced.name} and "remote_key" = any(${ids})`.execute(trx)
  const skip = new Set(known.map((one) => one.key))
  const fresh = rows.filter((row) => !skip.has(row.key))
  const unread = problems.filter((one) => !skip.has(one.remote_key))
  if (fresh.length === 0 && unread.length === 0) return
  const unfit = await matchRelations(trx, synced, taking.registry, fresh)
  const refused = await writeAs(trx, synced, taking, without(fresh, unfit), (some) => insertRows(trx, synced, some))
  await keepNotes(trx, synced, [...fresh.map((row) => row.key), ...unread.map((one) => one.remote_key)], fresh, [...unread, ...unfit, ...refused])
}

// Changes made here that a deleted record can take no more. Before the record goes, as its trigger would say they were withdrawn,
// but with the record held first, as a save takes them: one under way ends before, and its changes are lost too.
const loseChanges = async (trx: Db, synced: Synced, chosen: ReturnType<typeof sql>) => {
  await sql`select 1 from ${synced.table} t where ${chosen} order by t.${sql.id(synced.key)} for update`.execute(trx)
  await sql`with lost as (delete from "sync"."pending" p using ${synced.table} t where p."resource" = ${synced.name} and p."key" = t.${sql.id(synced.key)}::text and ${chosen} returning p.*)
    ${logging(synced, 'lost', sql`lost p where p."state" <> 'confirmed'`, { reason: sql`'The source deleted the record'` })}`.execute(trx)
}

/** Deletes records the source deleted, and remembers their ids, so a page read before that brings none back. */
export const takeDeleted = async (trx: Db, synced: Synced, taking: Taking, deleted: ReadonlyArray<{ key: string; person?: string }>) => {
  if (deleted.length === 0) return
  const { softDelete } = synced.entry.model
  const { keys: known, problems: unfit } = await sourceKeys(trx, synced, deleted.map((one) => one.key))
  const byKey = new Map(deleted.filter((one) => known.has(one.key)).map((one) => [known.get(one.key)!, { ...one, key: known.get(one.key)! }]))
  const keys = [...byKey.keys()]
  await sql`insert into "sync"."tombstones" select ${synced.name}, k from unnest(${keys}::text[]) k on conflict do nothing`.execute(trx)
  const problems = await writeAs(trx, synced, taking, [...byKey.values()], async (some) => {
    const chosen = sql`t.${sql.id(synced.remote)} in ${keysOf(synced, some.map((one) => one.key))}`
    if (synced.pushed.length > 0) await loseChanges(trx, synced, chosen)
    if (softDelete === undefined) return void (await sql`delete from ${synced.table} t where ${chosen}`.execute(trx))
    const at = sql.id(field(synced.entry, softDelete).column)
    await sql`update ${synced.table} t set ${at} = now() where ${chosen} and t.${at} is null`.execute(trx)
  })
  await keepNotes(trx, synced, [...keys, ...unfit.map((one) => one.remote_key)], [], [...unfit, ...problems])
}

/** Takes a page of what the source deleted. A row without an id deletes nothing and is kept among the problems. */
export const takeDeletes = async (trx: Db, synced: Synced, taking: Taking, given: readonly SyncRow[]) => {
  const named = given.flatMap((row) => {
    const key = idText(valueAt(row, synced.sync.key.from))
    const person = personIn(synced.sync, row)
    return key === undefined ? [] : [{ key, ...(person !== undefined && { person }) }]
  })
  await takeDeleted(trx, synced, taking, named)
  if (named.length === given.length) return
  const { key, problem } = withoutId(synced)
  await keepNotes(trx, synced, [key], [], [{ remote_key: key, problem }])
}

/** The most of a resource reading everything again may delete, or one record: past it something is wrong with the answer, not the records. */
const deletedShare = 0.25

/**
 * Deletes the records the source no longer lists, once everything was read again. A list that lacks more than a quarter
 * of ours, such as of a token that lost its rights, deletes nothing, and the problem is given.
 */
export const takeUnseen = async (trx: Db, synced: Synced, taking: Taking): Promise<string | undefined> => {
  const remote = sql.id(synced.remote)
  const { softDelete } = synced.entry.model
  const ours = sql`${synced.table} t where t.${remote} is not null and ${softDelete === undefined ? sql`true` : sql`t.${sql.id(field(synced.entry, softDelete).column)} is null`}`
  const { rows: [count] } = await sql<{ ours: number }>`select count(*)::int as ours from ${ours}`.execute(trx)
  const { rows: gone } = await sql<{ key: string }>`select t.${remote}::text as key from ${ours}
    and not exists (select 1 from "sync"."seen" s where s."resource" = ${synced.name} and s."remote_key" = t.${remote}::text)`.execute(trx)
  if (gone.length > 1 && gone.length > count!.ours * deletedShare) return `The source no longer lists ${gone.length} of ${count!.ours} records, so none was deleted`
  await takeDeleted(trx, synced, taking, gone)
  await dropUnlisted(trx, synced, gone.map((one) => one.key))
  await sql`delete from "sync"."seen" where "resource" = ${synced.name}`.execute(trx)
  return
}
