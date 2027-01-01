import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { isDatabaseError } from '../error-handler'
import type { MappedRow } from './map-row'
import { field, type Synced } from './synced'

/** A row that could not be taken, and why. */
export type Problem = { remote_key: string; problem: string }

const columnsOf = ({ entry, sync }: Synced) => Object.keys(sync.map).map((name) => field(entry, name).column)

const recordset = (synced: Synced, rows: readonly MappedRow[]) =>
  sql`jsonb_populate_recordset(null::${synced.table}, ${JSON.stringify(rows.map((row) => ({ ...row.values, [synced.remote]: row.key })))}::jsonb) as v`

/** Reads the rows as their columns have them, which fails at a value its column cannot hold. */
export const readAsColumns = async (trx: Db, synced: Synced, rows: readonly MappedRow[]) => {
  await sql`select 1 from ${recordset(synced, rows)}`.execute(trx)
}

const updateColumns = async (trx: Db, synced: Synced, names: readonly string[], rows: readonly MappedRow[]) => {
  if (names.length === 0) return
  const columns = names.map((name) => sql.id(name))
  const remote = sql.id(synced.remote)
  await sql`update ${synced.table} as t set ${sql.join(columns.map((column) => sql`${column} = v.${column}`))} from ${recordset(synced, rows)}
    where t.${remote} = v.${remote} and (${sql.join(columns.map((column) => sql`t.${column} is distinct from v.${column}`), sql` or `)})`.execute(trx)
}

/**
 * Writes what differs of the records that are here, so an unchanged row is no write and no history: a statement for all
 * rows that keep nothing of ours, which are nearly all, and one for each set of columns that others keep.
 */
export const updateRows = async (trx: Db, synced: Synced, rows: readonly MappedRow[]) => {
  const alike = new Map<string, MappedRow[]>()
  for (const row of rows) {
    const kept = JSON.stringify([...(row.keeps ?? [])].sort())
    alike.set(kept, [...(alike.get(kept) ?? []), row])
  }
  for (const some of alike.values()) await updateColumns(trx, synced, columnsOf(synced).filter((column) => !some[0]!.keeps?.includes(column)), some)
}

/** Adds the records that are not here. An insert that finds one would use up a key of the table each time, so they are left out first. What comes in while a record made here is on its way may be that one, so it is noted there, but not while it waits for a person. */
export const insertRows = async (trx: Db, synced: Synced, rows: readonly MappedRow[]) => {
  const columns = [synced.remote, ...columnsOf(synced)].map((name) => sql.id(name))
  const remote = sql.id(synced.remote)
  await sql`with made as (insert into ${synced.table} (${sql.join(columns)}) select ${sql.join(columns.map((column) => sql`v.${column}`))} from ${recordset(synced, rows)}
    where not exists (select 1 from ${synced.table} t where t.${remote} = v.${remote}) returning ${remote}::text as key)
    update "sync"."creations" c set "brought" = c."brought" || (select array_agg(key) from made) where c."resource" = ${synced.name} and exists (select 1 from made)
      and exists (select 1 from "sync"."pending" p where p."resource" = c."resource" and p."key" = c."key" and p."state" in ('waiting', 'sending'))`.execute(trx)
}

// A value the database refuses (class 22) or that breaks a constraint (class 23).
const refuses = (error: unknown): error is { message: string } => isDatabaseError(error) && /^2[23]/.test(error.code)

const refusal = async (trx: Db, write: () => Promise<void>) => {
  await sql`savepoint sync_write`.execute(trx)
  try {
    await write()
  } catch (error) {
    if (!refuses(error)) throw error
    await sql`rollback to savepoint sync_write`.execute(trx)
    // Going back to one keeps it, and a page of refused rows would pile them up.
    await sql`release savepoint sync_write`.execute(trx)
    return error.message
  }
  await sql`release savepoint sync_write`.execute(trx)
  return
}

/** Writes the rows together, or each alone when the database refuses one, and gives the ones it refused. */
export const writeEach = async <Row extends { key: string }>(trx: Db, rows: readonly Row[], write: (rows: readonly Row[]) => Promise<void>): Promise<Problem[]> => {
  if (rows.length === 0) return []
  if ((await refusal(trx, () => write(rows))) === undefined) return []
  const problems: Problem[] = []
  for (const row of rows) {
    const refused = await refusal(trx, () => write([row]))
    if (refused !== undefined) problems.push({ remote_key: row.key, problem: refused })
  }
  return problems
}
