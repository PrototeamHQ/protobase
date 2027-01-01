import { sql } from 'kysely'
import type { CheckedFilter, ResourceModel } from '@protobase/schema'
import { requireField } from './columns'
import type { Db } from './db'
import { QueryError } from './errors'
import { assertFilterRequirements } from './filter-requirements'
import { groupedSource } from './grouped-source'
import { toNumber } from './numbers'
import { withoutField } from './prune-filter'
import type { Scope } from './scope'
import { withStatementTimeout } from './with-statement-timeout'

const defaultLimit = 100
const maxLimit = 1000

/** `statementTimeoutMs` bounds the count in a transaction of its own; leave it out when `db` already bounds its statements. */
export type FacetOptions = { statementTimeoutMs?: number; limit?: number; scope?: Scope }
export type FacetCount = { value: unknown; count: number }

/** How many values a facet keeps, the most frequent first: `limit`, 100 by default, or a `QueryError`. */
export const facetLimit = (limit = defaultLimit) => {
  if (!Number.isInteger(limit) || limit < 1 || limit > maxLimit) {
    throw new QueryError('invalid_option', `limit must be between 1 and ${maxLimit}`)
  }
  return limit
}

/** Counts per value of `field`, with every filter applied except the ones on `field` itself. */
export const facetCounts = async (db: Db, model: ResourceModel, field: string, filter: CheckedFilter | undefined, options: FacetOptions): Promise<FacetCount[]> => {
  const target = requireField(model, field, 'filterable')
  const limit = facetLimit(options.limit)
  const others = withoutField(filter, field)
  await assertFilterRequirements(db, others, options.scope)
  return withStatementTimeout(db, options.statementTimeoutMs, async trx => {
    const { rows: source, column } = groupedSource(trx, model, target, others, options.scope)
    const rows = await source
      .select([sql`${column}`.as('value'), sql`count(*)::text`.as('n')])
      .groupBy(column)
      .orderBy(sql`count(*)`, 'desc')
      .orderBy(column, 'asc')
      .limit(limit)
      .execute()
    return rows.map(row => ({ value: row.value, count: toNumber(row.n) }))
  })
}
