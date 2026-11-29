import type { QueryResult } from 'kysely'
import type { ListQuery, ResourceModel } from '@protobase/schema'
import type { Db } from './db'
import { QueryError } from './errors'
import { assertFilterRequirements } from './filter-requirements'
import { rankAlias } from './internal-aliases'
import { clampLimit, extraSelections, type ListOptions, type ListResult } from './list-query'
import { buildRelatedRows } from './related-rows'
import type { Scope } from './scope'

/** How many rows a list keeps per value of a field: `limit_per=<field>:<limit>`. */
export type LimitPer = { field: string; limit: number }

/** The query `listPerValue` runs; `perValuePage` reads its answer. */
export const listPerValueQuery = (db: Db, model: ResourceModel, query: ListQuery, per: LimitPer, scope?: Scope, options: ListOptions = {}) => {
  if (query.cursor !== undefined) throw new QueryError('invalid_cursor', 'A page token cannot continue a list that keeps the first rows per value')
  return buildRelatedRows(db, model, {
    field: per.field,
    ...(query.filter && { filter: query.filter }),
    columns: query.columns ?? Object.keys(model.fields),
    ...(query.sort && { sort: query.sort }),
    limit: per.limit,
    total: clampLimit(query.limit),
  }, scope, extraSelections(model, options.extraColumns))
}

/** The page a `listPerValueQuery` answered: no further page, so no cursor either way. */
export const perValuePage = (result: QueryResult<unknown>): ListResult => ({
  rows: (result.rows as Array<Record<string, unknown>>).map(({ [rankAlias]: _rank, ...row }) => row),
  nextCursor: null,
  prevCursor: null,
})

/**
 * A list that keeps, per value of `per.field` among the rows the filter finds, the first `per.limit` in the list's
 * order: by value, then in that order within each value, at most `query.limit` rows in all. It has no further page, so
 * it takes no cursor and answers none.
 */
export const listPerValue = async (db: Db, model: ResourceModel, query: ListQuery, per: LimitPer, scope?: Scope, options: ListOptions = {}): Promise<ListResult> => {
  const built = listPerValueQuery(db, model, query, per, scope, options)
  await assertFilterRequirements(db, query.filter, scope)
  return perValuePage(await db.executeQuery(built))
}
