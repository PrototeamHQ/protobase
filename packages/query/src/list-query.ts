import { sql, type QueryResult } from 'kysely'
import type { CheckedFilter, ListQuery, ResourceModel } from '@protobase/schema'
import { keyQuery } from './compile-filter'
import { baseQuery } from './base-query'
import { columnRef, findField } from './columns'
import { decodeCursor, encodeCursor } from './cursor'
import type { Db } from './db'
import { QueryError } from './errors'
import type { Scope } from './scope'
import { assertFilterRequirements } from './filter-requirements'
import { pageAlias, rankAlias } from './internal-aliases'
import { orderTerm } from './order'
import { pagePicks, pageRowSelections, withPicks } from './pick-lookup'
import { seekCondition } from './seek'
import { effectiveSort, flip, type SortKey } from './sort'

export const maxLimit = 500

export type ListResult = {
  rows: Array<Record<string, unknown>>
  nextCursor: string | null
  prevCursor: string | null
}

/** An extra output column, mapped from a model field and never from raw SQL. */
export type ExtraColumn = { field: string; as: 'text'; alias: string }
export type ListOptions = {
  /** `as: 'text'` selects `column::text`, so timestamps and numerics keep full database precision. */
  extraColumns?: ExtraColumn[]
}

const keyAlias = (index: number) => `__pb_key${index}`
const sortAlias = (index: number) => `__pb_sort${index}`
// The columns a page reads only for itself: the cursor's keys, and with picking lookups the sort and what they read
const isInternal = (name: string) => name.startsWith('__pb_key') || name.startsWith('__pb_sort') || name.startsWith('__pb_row_')

export const clampLimit = (limit: number) => {
  if (!Number.isInteger(limit) || limit < 1) throw new QueryError('invalid_limit', 'limit must be a positive integer')
  return Math.min(limit, maxLimit)
}

const requestedFields = (model: ResourceModel, columns?: string[]) =>
  (columns ?? Object.keys(model.fields)).map(name => findField(model, name))

export type ListPlan = {
  /** The exact query listQuery runs (fetches limit + 1 rows); explain it, or execute it yourself. */
  query: ReturnType<typeof selectPage>
  limit: number
  keys: SortKey[]
  reverse: boolean
  hasCursor: boolean
}

/** The selections of `extraColumns`, refusing an alias that collides with a field or an internal column. */
export const extraSelections = (model: ResourceModel, extras: ExtraColumn[] = []) =>
  extras.map(({ field, as, alias }) => {
    if (as !== 'text') throw new QueryError('invalid_option', 'extraColumns only supports as: "text"')
    if (Object.hasOwn(model.fields, alias) || isInternal(alias) || alias === rankAlias) {
      throw new QueryError('invalid_option', `extra column alias "${alias}" collides with a field or internal column`)
    }
    return sql`${columnRef(findField(model, field))}::text`.as(alias)
  })

const selectPage = (db: Db, model: ResourceModel, query: ListQuery, scope: Scope | undefined, keys: SortKey[], cursorValues: Array<string | null> | undefined, options: ListOptions) => {
  const reading = query.direction ?? 'after'
  const reverse = reading === 'before'
  const fields = requestedFields(model, query.columns)
  // A picking lookup among them is read for the whole page at once, after the page
  const picks = pagePicks(fields)
  const direction = (key: SortKey) => (reverse ? flip(key.direction) : key.direction)
  // A complete row rule may have two mutually exclusive plans. Apply the same filters, seek, order
  // and page size to each before combining them, so even a rule that covers every row can seek.
  const plans = scope?.rowFilter && keyQuery(scope.rowFilter)?.pages?.()
  let select = baseQuery(db, model, query.filter, plans ? { ...scope, rowFilter: undefined } : scope)
    .select(fields.filter(field => !picks.some(pick => pick.name === field.name)).map(field => sql`${columnRef(field)}`.as(field.name)))
    .select(extraSelections(model, options.extraColumns))
    .select(keys.map((key, i) => sql`${columnRef(key.field)}::text`.as(keyAlias(i))))
  if (cursorValues) select = select.where(seekCondition(keys, cursorValues, reading))
  for (const key of keys) select = select.orderBy(orderTerm(key, direction(key)))
  const page = select.limit(clampLimit(query.limit) + 1)
  if (!plans && picks.length === 0) return page
  const sorted = page.select(keys.map((key, i) => sql`${columnRef(key.field)}`.as(sortAlias(i)))).select(pageRowSelections(picks))
  const rows = plans
    ? db.selectFrom(sql`(${sorted.where(plans[0])} union all ${sorted.where(plans[1])})`.as(pageAlias)).selectAll()
    : sorted
  return withPicks(db, rows, picks, keys.map((key, i) => orderTerm(key, direction(key), sql.id(pageAlias, sortAlias(i)))))
}

/** Validates the request and builds, without executing, the query listQuery runs; `listPage` reads its answer. */
export const listPlan = (db: Db, model: ResourceModel, query: ListQuery, scope?: Scope, options: ListOptions = {}): ListPlan => {
  const limit = clampLimit(query.limit)
  const keys = effectiveSort(model, query.sort)
  const cursorValues = query.cursor === undefined ? undefined : decodeCursor(query.cursor, keys, query.filter, scope)
  return {
    query: selectPage(db, model, query, scope, keys, cursorValues, options),
    limit,
    keys,
    reverse: query.direction === 'before',
    hasCursor: cursorValues !== undefined,
  }
}

/** `listPlan`, once the filter's requirements are checked (`assertFilterRequirements`). */
export const buildListQuery = async (db: Db, model: ResourceModel, query: ListQuery, scope?: Scope, options: ListOptions = {}): Promise<ListPlan> => {
  await assertFilterRequirements(db, query.filter, scope)
  return listPlan(db, model, query, scope, options)
}

/** The page the answer to `plan`'s query gives, with its page tokens for `filter` and `scope`. */
export const listPage = (plan: ListPlan, result: QueryResult<unknown>, filter?: CheckedFilter, scope?: Scope): ListResult => {
  const { limit, keys, reverse, hasCursor } = plan
  const fetched = result.rows as Array<Record<string, unknown>>
  const more = fetched.length > limit
  const page = more ? fetched.slice(0, limit) : [...fetched]
  if (reverse) page.reverse()

  const cursorOf = (row: Record<string, unknown>) => encodeCursor(keys, keys.map((_, i) => (row[keyAlias(i)] === null ? null : String(row[keyAlias(i)]))), filter, scope)
  const first = page[0]
  const last = page.at(-1)

  return {
    rows: page.map(row => Object.fromEntries(Object.entries(row).filter(([name]) => !isInternal(name)))),
    nextCursor: last && (reverse ? hasCursor : more) ? cursorOf(last) : null,
    prevCursor: first && (reverse ? more : hasCursor) ? cursorOf(first) : null,
  }
}

export const listQuery = async (db: Db, model: ResourceModel, query: ListQuery, scope?: Scope, options: ListOptions = {}): Promise<ListResult> => {
  const plan = await buildListQuery(db, model, query, scope, options)
  return listPage(plan, await db.executeQuery(plan.query), query.filter, scope)
}
