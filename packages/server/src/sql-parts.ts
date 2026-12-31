import { sql, type Expression, type SqlBool } from 'kysely'
import { columnRef, compileFilter, shownWhereOf } from '@protobase/query'
import type { CheckedFilter, FieldModel, ResourceModel } from '@protobase/schema'
import type { Entry } from './registry'
import type { TenantValue } from './types'

export const etagAlias = '__pb_etag'

export const tableId = (model: ResourceModel) => {
  const { schema, name } = model.table
  return schema ? sql.id(schema, name) : sql.id(name)
}

export const columnId = (field: FieldModel) => sql<unknown>`${sql.id(field.column)}`

// A lookup field has no column: its value is read from the linked table, matched with the row aliased `t`, as is what
// shows a field on some rows only
export const aliasedColumn = (field: FieldModel) => sql`${field.lookup || shownWhereOf(field) ? columnRef(field) : columnId(field)} as ${sql.id(field.name)}`

/**
 * `column as "field"` for the given fields (default: every column), plus the ETag source column as exact text when the
 * table has one. A lookup field among them reads the table as `t`; a reader field is left out.
 */
export const returningList = (entry: Entry, fields: FieldModel[] = Object.values(entry.model.fields)) => {
  // A reader field has no column: it is worked out once the rows are read
  const columns = fields.filter((field) => !field.reader).map(aliasedColumn)
  if (entry.etag) columns.push(sql`${columnId(entry.etag.field)}::text as ${sql.id(etagAlias)}`)
  return sql.join(columns)
}

const columnNamed = (model: ResourceModel, name: string) => {
  const field = Object.hasOwn(model.fields, name) ? model.fields[name] : undefined
  return field ? columnId(field) : sql<unknown>`${sql.id(name)}`
}

export type DeletedRows = 'hide' | 'show' | 'only'

/**
 * Rows of the caller's tenant (of no tenant for `null`), live ones unless `deleted` says otherwise: the conditions every
 * statement on a resource starts with.
 */
export const scopeConditions = (model: ResourceModel, tenant?: TenantValue | null, deleted: DeletedRows = 'hide') => {
  const conditions: Expression<SqlBool>[] = []
  if (model.softDelete && deleted !== 'show') {
    conditions.push(sql<SqlBool>`${columnNamed(model, model.softDelete)} is ${sql.raw(deleted === 'only' ? 'not null' : 'null')}`)
  }
  if (model.tenant && tenant === null) conditions.push(sql<SqlBool>`${columnNamed(model, model.tenant)} is null`)
  else if (model.tenant && tenant !== undefined) conditions.push(sql<SqlBool>`${columnNamed(model, model.tenant)} = ${tenant}`)
  return conditions
}

export const keyConditions = (model: ResourceModel, key: readonly (string | number)[]) =>
  model.primaryKey.map((name, i) => sql<SqlBool>`${columnId(model.fields[name]!)} = ${key[i]!}`)

export const filterCondition = (model: ResourceModel, filter?: CheckedFilter, byKey = true) =>
  filter ? [compileFilter(model, filter, { byKey })] : []

export const whereClause = (conditions: Expression<SqlBool>[]) =>
  conditions.length === 0 ? sql`` : sql` where ${sql.join(conditions, sql` and `)}`
