import { sql } from 'kysely'
import type { CheckedFilter, ResourceModel } from '@protobase/schema'
import { requireField } from './columns'
import type { Db } from './db'
import { QueryError } from './errors'
import { assertFilterRequirements } from './filter-requirements'
import { groupedSource } from './grouped-source'
import { measureSql, measureValue, type Measure } from './measure'
import { countSql } from './rollup-measure'
import { toNumber } from './numbers'
import { checkPerLimit, firstPerValue, ownerAlias, rankAlias } from './related-rows'
import type { Scope } from './scope'
import { withStatementTimeout } from './with-statement-timeout'

const defaultLimit = 100
const maxLimit = 1000

export type GroupTotalsOptions = {
  /** Bounds the totals in a transaction of their own; left out when `db` already bounds its statements. */
  statementTimeoutMs?: number
  filter?: CheckedFilter
  measure?: Measure
  limit?: number
  scope?: Scope
  /** Groups by `field` too and keeps, per value of it, the first `limit` groups. */
  per?: { field: string; limit: number }
}
/**
 * One value of the grouped field: how many rows have it and, with a measure, their sum or average; with `per`, the
 * value of the per field it is a group of.
 */
export type GroupTotal = { per?: unknown; value: unknown; count: number; sum?: number | null; average?: number | null; maximum?: number | null }

/**
 * Rows per value of `field` under the whole filter, largest first: by the measure when there is one, else by count.
 * Unlike facets, the filter's own terms on `field` apply too, so the groups add up to what the filter finds.
 */
export const groupTotals = async (db: Db, model: ResourceModel, field: string, options: GroupTotalsOptions): Promise<GroupTotal[]> => {
  const target = requireField(model, field, 'filterable')
  if (target.type === 'json') throw new QueryError('unsupported_field_type', `Cannot group by "${field}", which is json`)
  const limit = options.limit ?? defaultLimit
  if (!Number.isInteger(limit) || limit < 1 || limit > maxLimit) {
    throw new QueryError('invalid_option', `limit must be between 1 and ${maxLimit}`)
  }
  const { measure } = options
  const amount = measure ? measureSql(model, measure) : undefined
  await assertFilterRequirements(db, options.filter, options.scope)
  const grouped = (trx: Db) => {
    const { rows, column } = groupedSource(trx, model, target, options.filter, options.scope)
    const order = amount ? sql`${amount} desc nulls last, ${column} asc` : sql`${countSql(model)} desc, ${column} asc`
    const groups = rows
      .select([sql`${column}`.as('value'), sql`${countSql(model)}::text`.as('n'), ...(amount ? [sql`${amount}::text`.as('m')] : [])])
      .groupBy(column)
      .orderBy(order)
    return { groups, order }
  }
  const { per } = options
  if (per) checkPerLimit(per.limit)
  return withStatementTimeout(db, options.statementTimeoutMs, async trx => {
    const { groups, order } = grouped(trx)
    const rows = per
      ? await firstPerValue(trx, model, { field: per.field, ...(options.filter && { filter: options.filter }) }, options.scope, sameValue =>
          groups.select(sql`row_number() over (order by ${order})`.as(rankAlias)).where(sameValue).limit(per.limit))
          .select(sql.ref(`k.${ownerAlias}`).as('per'))
          .selectAll('r')
          .limit(limit)
          .execute()
      : await groups.limit(limit).execute()
    return (rows as Array<Record<string, unknown>>).map(row => {
      const total = { ...(per && { per: row.per }), value: row.value, count: toNumber(row.n) }
      return measure ? { ...total, [measure.kind]: measureValue(row.m) } : total
    })
  })
}
