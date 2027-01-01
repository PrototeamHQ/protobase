import { sql, type Expression, type RawBuilder, type SqlBool } from 'kysely'
import type { FieldModel, ResourceModel } from '@protobase/schema'
import { QueryError } from './errors'
import { pickedAlias, rowsAlias } from './internal-aliases'
import { lookupReadOf, type CompiledPick, type LookupRead } from './lookup-read'
import { shownWhereOf } from './shown-where'

export const tableAlias = 't'

export const tableSource = (model: ResourceModel) => {
  const { schema, name } = model.table
  const table = schema ? sql.id(schema, name) : sql.id(name)
  return sql`${table}`.as(tableAlias)
}

const whereAll = (conditions: Expression<SqlBool>[]) => (conditions.length === 0 ? sql`` : sql` where ${sql.join(conditions, sql` and `)}`)

/**
 * A lookup field's value: the linked field of the one linked record the caller reads, or null. The linked table is
 * aliased `t` inside its own subquery, so its conditions read its columns, and only the link reads the outer row.
 */
const lookupValue = (read: LookupRead) => {
  const linked = sql`select ${sql.id(tableAlias, read.match.column)} as k, ${columnRef(read.value)} as v from ${tableSource(read.model)}${whereAll(read.conditions)}`
  return sql<unknown>`(select l.v from (${linked}) as l where l.k = ${columnRef(read.link)})`
}

/**
 * The picked value of each row of `rows`, a query selecting the pick's fields (`pick.rows`) under their names: one row
 * per distinct value of them, with those fields and the linked field as `pickedAlias`. The rows stand in a derived table aliased
 * `__pb_rows`, which `{{name}}` in the pick's filters reads, and `distinct on` their fields keeps the first linked
 * record of each in the pick's order: one grouped query for all of them.
 */
export const pickedValues = (read: LookupRead & { pick: CompiledPick }, rows: RawBuilder<unknown>) => {
  const keys = read.pick.rows.map((field) => sql.id(rowsAlias, field.name))
  const matched = sql`${columnRef(read.match)} = ${sql.id(rowsAlias, read.link.name)}`
  const linked = sql`from (${rows}) as ${sql.id(rowsAlias)} join ${tableSource(read.model)} on ${matched}${whereAll(read.pick.where)}`
  return sql`select distinct on (${sql.join(keys)}) ${sql.join(keys)}, ${columnRef(read.value)} as ${sql.id(pickedAlias)} ${linked} order by ${sql.join([...keys, ...read.pick.order])}`
}

// A picking lookup's value for the one row of the table aliased `t`, such as a record's read
const pickedValue = (read: LookupRead & { pick: CompiledPick }) => {
  const row = sql`select ${sql.join(read.pick.rows.map((field) => sql`${columnRef(field)} as ${sql.id(field.name)}`))}`
  return sql<unknown>`(select ${sql.id('p', pickedAlias)} from (${pickedValues(read, row)}) as p)`
}

/**
 * The column of a field of the table aliased `t`, or a lookup field's value. A picking lookup's is its grouped query
 * for this one row; a list reads it for its whole page at once (`withPicks`). A field shown on some rows only
 * (`withShownWhere`) is null on the rest.
 */
export const columnRef = (field: FieldModel): RawBuilder<unknown> => {
  const read = lookupReadOf(field)
  if (!read) {
    const column = sql<unknown>`${sql.id(tableAlias, field.column)}`
    const shown = shownWhereOf(field)
    return shown ? sql<unknown>`case when ${shown} then ${column} end` : column
  }
  return read.pick ? pickedValue({ ...read, pick: read.pick }) : lookupValue(read)
}

export const findField = (model: ResourceModel, name: string) => {
  const field = Object.hasOwn(model.fields, name) ? model.fields[name] : undefined
  if (!field) throw new QueryError('unknown_field', `Unknown field "${name}" on resource "${model.name}"`)
  return field
}

export const requireField = (model: ResourceModel, name: string, capability: 'filterable' | 'sortable') => {
  const field = findField(model, name)
  if (field[capability]) return field
  throw new QueryError(
    capability === 'filterable' ? 'not_filterable' : 'not_sortable',
    `Field "${name}" is not ${capability}`,
  )
}

/** Primary key entries may name a field or its column. */
export const primaryKeyFields = (model: ResourceModel) =>
  model.primaryKey.map(key => {
    const field = Object.hasOwn(model.fields, key)
      ? model.fields[key]
      : Object.values(model.fields).find(candidate => candidate.column === key)
    if (!field) throw new QueryError('unknown_field', `Primary key "${key}" is not a field of "${model.name}"`)
    return field
  })
