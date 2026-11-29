import { sql, type Compilable, type QueryResult } from 'kysely'
import type { CheckedFilter, ResourceModel } from '@protobase/schema'
import { baseQuery } from './base-query'
import type { Db } from './db'
import { fullModelOf, type Scope } from './scope'
import { quoteIdent } from './db'
import { assertFilterRequirements } from './filter-requirements'
import { explainQuery, planOf } from './explain'
import { toNumber } from './numbers'

const planQuery = (db: Db, model: ResourceModel, filter?: CheckedFilter, scope?: Scope): Compilable<unknown> => {
  const counted = baseQuery(db, model, filter, scope).select(sql.lit(1).as('one'))
  return { compile: () => explainQuery(counted.compile()) }
}

const reltuplesQuery = (db: Db, model: ResourceModel): Compilable<unknown> => {
  const { schema, name } = model.table
  const qualified = schema ? `${quoteIdent(schema)}.${quoteIdent(name)}` : quoteIdent(name)
  const query = sql`select reltuples::float8 as reltuples from pg_class where oid = to_regclass(${qualified})`
  return { compile: () => query.compile(db) }
}

const narrows = (model: ResourceModel, filter?: CheckedFilter, scope?: Scope) => {
  const full = fullModelOf(model, scope)
  return Boolean(filter || scope?.rowFilter || scope?.within || scope?.parents?.length || full.softDelete || full.tenant || model.softDelete || model.tenant)
}

/**
 * The queries `estimateOf` reads an estimate from. With a filter, or a soft delete, tenant or row filter to narrow by,
 * that is the planner's row estimate. Without, it is pg_class.reltuples, which is O(1), and the planner's estimate
 * too, for a table never analyzed: both are sent at once, as planning a bare scan costs little.
 */
export const estimateQueries = (db: Db, model: ResourceModel, filter?: CheckedFilter, scope?: Scope) =>
  narrows(model, filter, scope) ? [planQuery(db, model, filter, scope)] : [reltuplesQuery(db, model), planQuery(db, model)]

/** The estimate of live rows matching the filter that the answers to `estimateQueries` give, in their order. */
export const estimateOf = (results: readonly QueryResult<unknown>[]) => {
  const planned = Math.round(planOf(results.at(-1)!)['Plan Rows'])
  if (results.length === 1) return planned
  const reltuples = toNumber((results[0]!.rows[0] as { reltuples?: unknown } | undefined)?.reltuples ?? -1)
  return reltuples >= 0 ? Math.round(reltuples) : planned
}

/** Planner estimate of the number of live rows matching the filter (`estimateQueries`). */
export const estimateCount = async (db: Db, model: ResourceModel, filter?: CheckedFilter, scope?: Scope) => {
  await assertFilterRequirements(db, filter, scope)
  return estimateOf(await Promise.all(estimateQueries(db, model, filter, scope).map((query) => db.executeQuery(query))))
}
