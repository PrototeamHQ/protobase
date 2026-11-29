import { sql, type Expression, type RawBuilder, type SqlBool } from 'kysely'
import { storedValue } from './encryption/stored-value'
import type { Entry } from './registry'
import { columnId, keyConditions, scopeConditions, tableId, whereClause } from './sql-parts'
import type { Row, TenantValue } from './types'

/** The columns and values of an insert, or `default values` for none. */
export const insertBody = (entry: Entry, values: Row) => {
  const fields = Object.keys(values).map((name) => entry.model.fields[name]!)
  return fields.length === 0
    ? sql`default values`
    : sql`(${sql.join(fields.map(columnId))}) values (${sql.join(fields.map((field) => storedValue(field, values[field.name])))})`
}

// A version or updated_at column that the table maintains itself is bumped here too, so ETags change even without a trigger.
export const etagBump = (entry: Entry): Expression<unknown>[] => {
  if (!entry.etag) return []
  const column = columnId(entry.etag.field)
  return [entry.etag.kind === 'version' ? sql`${column} = ${column} + 1` : sql`${column} = clock_timestamp()`]
}

/** Inserts a row, returning `returning`. */
export const insertStatement = (entry: Entry, values: Row, returning: RawBuilder<unknown>) =>
  sql`insert into ${tableId(entry.model)} ${insertBody(entry, values)} returning ${returning}`

/** Updates the row of the caller's tenant with this key that meets `conditions` too, returning `returning`. */
export const updateStatement = (entry: Entry, key: readonly (string | number)[], tenant: TenantValue | undefined, values: Row, returning: RawBuilder<unknown>, conditions: Expression<SqlBool>[] = []) => {
  const assignments = [
    ...Object.entries(values).map(([name, value]) => {
      const field = entry.model.fields[name]!
      return sql`${columnId(field)} = ${storedValue(field, value)}`
    }),
    ...etagBump(entry),
  ]
  const where = [...scopeConditions(entry.model, tenant), ...keyConditions(entry.model, key), ...conditions]
  return sql`update ${tableId(entry.model)} as t set ${sql.join(assignments)}${whereClause(where)} returning ${returning}`
}

/**
 * Deletes the live row of the caller's tenant with this key that meets `conditions` too, returning `returning`: sets its
 * soft delete column, on a resource that soft deletes.
 */
export const deleteStatement = (entry: Entry, key: readonly (string | number)[], tenant: TenantValue | undefined, returning: RawBuilder<unknown>, conditions: Expression<SqlBool>[] = []) => {
  const { model } = entry
  const where = whereClause([...scopeConditions(model, tenant), ...keyConditions(model, key), ...conditions])
  const softField = model.softDelete ? model.fields[model.softDelete] : undefined
  if (model.softDelete && !softField) throw new Error(`Soft delete field "${model.softDelete}" is not a field of "${model.name}"`)
  return softField
    ? sql`update ${tableId(model)} as t set ${columnId(softField)} = clock_timestamp()${where} returning ${returning}`
    : sql`delete from ${tableId(model)} as t${where} returning ${returning}`
}
