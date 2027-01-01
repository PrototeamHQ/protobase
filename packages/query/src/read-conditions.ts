import { sql, type Expression, type SqlBool } from 'kysely'
import type { ResourceModel } from '@protobase/schema'
import { columnRef } from './columns'
import { compileFilter } from './compile-filter'
import { parentKeys } from './parent-keys'
import { fullModelOf, type ParentRead, type RelatedAcross, type Scope } from './scope'
import { asStored, shownWhereOf } from './shown-where'
import { tenantCondition } from './tenant-condition'

const softDeleteColumn = (model: ResourceModel, name: string) => {
  const field = Object.hasOwn(model.fields, name) ? model.fields[name] : undefined
  return field ? columnRef(field) : sql<unknown>`${sql.id('t', name)}`
}

const keysOf = (parent: NonNullable<ParentRead['parent']>, related: ParentRead['related']) => {
  const subfilter = related?.filter ? [compileFilter(related.model, related.filter)] : []
  return parentKeys(parent, related?.page, [...readConditions(parent.model, parent.scope), ...subfilter])
}

// The place of the reads without a tenant, which are for the rows of any other tenant and of none
const restPlace = -1

// The keys each tenant's read gives, beside that tenant's place among the reads
const keysAcross = ({ reads }: RelatedAcross) =>
  sql.join(reads.map(({ value, read }, place) => sql`select s.k, ${sql.lit(value === undefined ? restPlace : place)} from (${keysOf(read.parent!, read.related)}) as s(k)`), sql` union all `)

// The listed row's tenant as its place among the reads: its column compares with each value as `tenantCondition` has it
// do, so one value written two ways, such as a uuid in capitals, is one tenant in both
const samePlace = ({ tenant, reads }: RelatedAcross) => {
  const named = reads.flatMap(({ value }, place) => (value === undefined ? [] : [sql`when ${value} then ${sql.lit(place)}`]))
  // Without a tenant named, every row reads the same keys
  if (named.length === 0) return sql``
  const rest = named.length === reads.length ? sql`` : sql` else ${sql.lit(restPlace)}`
  return sql` and p.o = case ${columnRef(tenant)} ${sql.join(named, sql` `)}${rest} end`
}

/**
 * A `related()` term the planner reads as a join, so its keys' index serves it: `not in` would read every key first,
 * and one subquery per tenant under OR the table once for each. `t` in the outer condition is the listed row, as the
 * subquery's own `t` is one level further in.
 */
const relatedExists = (read: ParentRead, parent: NonNullable<ParentRead['parent']>, related: NonNullable<ParentRead['related']>) => {
  const { across, negated } = related
  const rows = across ? sql`(${keysAcross(across)}) as p(k, o)` : sql`(${keysOf(parent, related)}) as p(k)`
  const tenant = across ? samePlace(across) : sql``
  const shown = shownWhereOf(read.field)
  const exists = sql<SqlBool>`exists (select from ${rows} where p.k = ${columnRef(asStored(read.field))}${tenant}${shown ? sql` and ${shown}` : sql``})`
  return negated ? sql<SqlBool>`not ${exists}` : exists
}

// The row names its resource and its key in text, which is read as the key's own type so that resource's index serves it
const namedExists = (field: ParentRead['field'], { of, reads }: NonNullable<ParentRead['among']>): Expression<SqlBool> => {
  if (reads.length === 0) return sql<SqlBool>`false`
  const key = columnRef(field)
  const terms = reads.map(({ resource, type, parent }) => {
    const named = sql`${columnRef(of)} = ${resource}`
    return sql<SqlBool>`(${named} and exists (select from (${keysOf(parent, undefined)}) as p(k) where p.k = case when ${named} and pg_input_is_valid(${key}, ${sql.lit(type)}) then ${key}::${sql.raw(type)} end))`
  })
  return sql<SqlBool>`(${sql.join(terms, sql` or `)})`
}

/**
 * `fk in (select key from parent where <the caller's scope on it>)`, or `false` when the caller reads no parent; a
 * nullable `fk` also keeps the rows that name no parent, unless this is a `related()` term, which also holds its
 * subfilter and its page. The subquery aliases the parent `t` too, so its conditions read the parent's columns and only `fk` reads the
 * outer row. A row that shows the caller no `fk` matches no term.
 */
export const parentCondition = (read: ParentRead): Expression<SqlBool> => {
  if (read.among) return namedExists(read.field, read.among)
  const { parent, related } = read
  if (parent && (related?.negated || related?.across)) return relatedExists(read, parent, related)
  const column = columnRef(asStored(read.field))
  const shown = shownWhereOf(read.field)
  const within = parent
    ? shown
      ? sql<SqlBool>`(${column} in (${keysOf(parent, related)}) and ${shown})`
      : sql<SqlBool>`${column} in (${keysOf(parent, related)})`
    : sql<SqlBool>`false`
  return read.field.nullable && !related ? sql<SqlBool>`(${column} is null or ${within})` : within
}

const all = (conditions: Expression<SqlBool>[]) => (conditions.length === 0 ? sql<SqlBool>`true` : sql<SqlBool>`(${sql.join(conditions, sql` and `)})`)

// The tenant, the row filter and the parents of one scope.
const withinScope = (model: ResourceModel, scope?: Scope): Expression<SqlBool>[] => {
  const tenant = tenantCondition(model, scope)
  return [
    ...(tenant ? [tenant] : []),
    ...(scope?.rowFilter ? [compileFilter(fullModelOf(model, scope), scope.rowFilter)] : []),
    ...(scope?.parents ?? []).map(parentCondition),
  ]
}

/** The rows within any of these scopes of the table aliased as `t`. */
export const anyOfCondition = (model: ResourceModel, scopes: readonly Scope[]) =>
  sql<SqlBool>`(${sql.join(scopes.map((scope) => all(withinScope(model, scope))), sql` or `)})`

/** What the scope hides of the table aliased as `t`: soft-deleted rows, other tenants, the row filter and unread parents. */
export const readConditions = (model: ResourceModel, scope?: Scope): Expression<SqlBool>[] => {
  const full = fullModelOf(model, scope)
  const softDelete = full.softDelete ?? model.softDelete
  return [
    ...(softDelete ? [sql<SqlBool>`${softDeleteColumn(full, softDelete)} is null`] : []),
    ...(scope?.anyOf ? [anyOfCondition(model, scope.anyOf), ...(scope.parents ?? []).map(parentCondition)] : withinScope(model, scope)),
    ...(scope?.within ? [compileFilter(full, scope.within)] : []),
  ]
}
