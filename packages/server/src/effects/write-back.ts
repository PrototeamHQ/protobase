import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { KeyValue } from '@protobase/schema'
import { decodeKey } from '@protobase/schema/internal'
import { tableSql } from '../changes/capture-sql'
import { isDatabaseError } from '../error-handler'
import type { Entry } from '../registry'
import type { Outcome } from './run-batch'

/** A handle to write into the record of `key`. */
export type Handle = { key: string; value: unknown }

/**
 * Writes the handles into the field of their records, in one statement: each record's key and handle become a row of
 * the table's own type, so Postgres converts every value as the column takes it. A record whose handle is already that
 * value is not written, nor one that is gone.
 */
export const writeHandles = async (db: Db, entry: Entry, field: string, handles: readonly Handle[]) => {
  if (handles.length === 0) return
  const { model } = entry
  const keys = model.primaryKey.map((name) => model.fields[name]!.column)
  const column = model.fields[field]!.column
  const rows = handles.map(({ key, value }) => {
    const decoded = decodeKey(key, entry.keyTypes)
    const parts = (Array.isArray(decoded) ? decoded : [decoded]) as KeyValue[]
    return { ...Object.fromEntries(keys.map((name, index) => [name, parts[index]])), [column]: value }
  })
  const table = sql.raw(tableSql(model))
  const match = sql.join(keys.map((name) => sql`t.${sql.id(name)} = v.${sql.id(name)}`), sql` and `)
  await sql`update ${table} as t set ${sql.id(column)} = v.${sql.id(column)} from jsonb_populate_recordset(null::${table}, ${JSON.stringify(rows)}::jsonb) as v
    where ${match} and t.${sql.id(column)} is distinct from v.${sql.id(column)}`.execute(db)
}

// A value the database refuses to store: one its column cannot take (class 22) or that breaks a constraint (class 23).
const refusesValue = (error: unknown): error is { message: string } => isDatabaseError(error) && /^2[23]/.test(error.code)

// Runs `write` in a savepoint, and gives the database's refusal of its values, rolled back, or nothing once written.
const refusal = async (db: Db, write: () => Promise<void>) => {
  await sql`savepoint write_back`.execute(db)
  try {
    await write()
  } catch (error) {
    if (!refusesValue(error)) throw error
    await sql`rollback to savepoint write_back`.execute(db)
    return error.message
  }
  await sql`release savepoint write_back`.execute(db)
  return undefined
}

const handlesOf = (outcomes: readonly Outcome[]) => outcomes.flatMap((outcome) => (outcome.ok && outcome.value !== undefined ? [{ key: outcome.change.key, value: outcome.value }] : []))

/**
 * Writes back the handles of the changes in step, in the transaction `db` is, and gives the outcomes back. When the
 * database refuses one, such as a handle a check rejects, each is written alone, and a change whose handle it refuses
 * fails with why, for its retry, while the others go.
 */
export const writeOutcomes = async (db: Db, entry: Entry, field: string, outcomes: readonly Outcome[]): Promise<Outcome[]> => {
  if ((await refusal(db, () => writeHandles(db, entry, field, handlesOf(outcomes)))) === undefined) return [...outcomes]
  const written: Outcome[] = []
  for (const outcome of outcomes) {
    const refused = await refusal(db, () => writeHandles(db, entry, field, handlesOf([outcome])))
    written.push(refused === undefined ? outcome : { change: outcome.change, ok: false, error: `The handle could not be written back: ${refused}` })
  }
  return written
}
