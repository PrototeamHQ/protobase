import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { isDatabaseError } from '../error-handler'
import type { MappedRow } from './map-row'
import { field, type Synced } from './synced'

/** A row that could not be taken, and why. */
export type Problem = { remote_key: string; problem: string }

const columnsOf = ({ entry, sync }: Synced) => Object.keys(sync.map).map((name) => sql.id(field(entry, name).column))

const recordset = (synced: Synced, rows: readonly MappedRow[]) =>
  sql`jsonb_populate_recordset(null::${synced.table}, ${JSON.stringify(rows.map((row) => ({ ...row.values, [synced.remote]: row.key })))}::jsonb) as v`

/** Writes what differs of the records that are here, so an unchanged row is no write and no history. */
export const updateRows = async (trx: Db, synced: Synced, rows: readonly MappedRow[]) => {
  const columns = columnsOf(synced)
  if (columns.length === 0) return
  const remote = sql.id(synced.remote)
  await sql`update ${synced.table} as t set ${sql.join(columns.map((column) => sql`${column} = v.${column}`))} from ${recordset(synced, rows)}
    where t.${remote} = v.${remote} and (${sql.join(columns.map((column) => sql`t.${column} is distinct from v.${column}`), sql` or `)})`.execute(trx)
}

/** Adds the records that are not here. An insert that finds one would use up a key of the table each time, so they are left out first. */
export const insertRows = async (trx: Db, synced: Synced, rows: readonly MappedRow[]) => {
  const columns = [sql.id(synced.remote), ...columnsOf(synced)]
  const remote = sql.id(synced.remote)
  await sql`insert into ${synced.table} (${sql.join(columns)}) select ${sql.join(columns.map((column) => sql`v.${column}`))} from ${recordset(synced, rows)}
    where not exists (select 1 from ${synced.table} t where t.${remote} = v.${remote})`.execute(trx)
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
