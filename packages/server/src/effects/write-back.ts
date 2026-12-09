import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { KeyValue } from '@protobase/schema'
import { decodeKey } from '@protobase/schema/internal'
import { tableSql } from '../changes/capture-sql'
import type { Entry } from '../registry'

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
