import { sql } from 'kysely'
import { z } from 'zod'
import { facetCounts, histogram, series, withoutField, type Db, type FacetCount, batchEachQuery } from '@protobase/query'
import { anyOfCondition, parentCondition, tenantCondition, type Granularity, type Scope } from '@protobase/query'
import type { Deps } from './deps'
import type { FilterExpr, ResourceModel } from '@protobase/schema'
import { badRequest } from './problem'
import { parseParams } from './params'
import { labelRequests, relatedLabels, type LabelRequest } from './related-labels'
import type { Entry } from './registry'
import { rangeEnd, rangeStart } from './range-ends'
import { readFilter } from './related-filter'
import { readingAccess } from './read-scope'
import { requireOperation, type RequestAccess } from './request-access'
import { columnId, filterCondition, scopeConditions, tableId, whereClause } from './sql-parts'
import type { Session } from './types'

const field = z.string().min(1)
const filter = z.string().optional()

export const facetParams = z.object({ field, filter, limit: z.coerce.number().int().optional(), label: z.string().min(1).optional() })
export const seriesParams = z.object({
  field,
  filter,
  range: z.enum(['1h', '24h', '7d', '30d', '90d', '1y', 'all']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  granularity: z.enum(['minute', '5_minutes', '15_minutes', 'hour', 'day', 'week', 'month']).default('day'),
  time_zone: z.string().optional(),
})
export const histogramParams = z.object({ field, filter, buckets: z.coerce.number().int().default(20) })

const hourMs = 3_600_000
const rangeMs = { '1h': hourMs, '24h': 24 * hourMs, '7d': 7 * 24 * hourMs, '30d': 30 * 24 * hourMs, '90d': 90 * 24 * hourMs, '1y': 365 * 24 * hourMs }

// Aggregates are reads: the caller's filter is checked against the model as the caller sees it (a hidden field is an
// unknown field), and the tenant and the access row filter are applied by the query layer's scope.
export const scoped = async (deps: Deps, entry: Entry, session: Session, source?: string, within?: FilterExpr) => {
  const access = await readingAccess(deps, entry, session)
  requireOperation(access, 'list')
  return { access, model: access.model, ...(await readFilter(access, access.model, access.full, source, undefined, within)) }
}

/**
 * Counts per value of a field, ignoring the filter's own terms on that field (AIP-160 filters, UI facet panels). With
 * `label`, a relation's values carry the `label` field of the record each points at, read as a list's `labels` reads it.
 */
export const facets = async (deps: Deps, entry: Entry, session: Session, input: unknown, within?: FilterExpr) => {
  const params = parseParams(facetParams, input)
  const { model, filter: checked, scope } = await scoped(deps, entry, session, params.filter, within)
  const labels = params.label === undefined ? [] : await labelRequests(deps, session, model, [params.field], `${params.field}.${params.label}`)
  const others = withoutField(checked, params.field)
  const warning = await deps.guard(entry, { ...(others && { filter: others }), groupBy: params.field }, { model, scope })
  const body = await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, async (trx) => {
    const counts = await facetCounts(trx, model, params.field, checked, {
      ...(params.limit !== undefined && { limit: params.limit }),
      scope,
    })
    return { field: params.field, facets: await namedFacets(trx, labels, params.field, counts) }
  })
  return { body, warning }
}

/** A facet's counts, each value of a relation with the `label` of the record it points at when `labels` asks for it. */
export const namedFacets = async (db: Db, labels: LabelRequest[], field: string, counts: FacetCount[]) => {
  const names = (await relatedLabels(db, labels, counts.map((facet) => ({ [field]: facet.value }))))[field] ?? {}
  return counts.map((facet) => {
    const label = facet.value === null ? undefined : names[String(facet.value)]
    return label === undefined ? facet : { ...facet, label }
  })
}

const earliest = async (deps: Deps, access: RequestAccess, fieldName: string, scope: Scope) => {
  const target = access.model.fields[fieldName]!
  // A list across tenants, or of rows of none too, names them all, as the query layer reads them
  const across = scope.tenantValues || scope.withoutTenant ? [tenantCondition(access.full, scope)!] : scope.anyOf ? [anyOfCondition(access.full, scope.anyOf)] : []
  const conditions = [...scopeConditions(access.full, scope.withoutTenant ? undefined : scope.tenantValue), ...across, ...filterCondition(access.full, scope.rowFilter, false), ...(scope.parents ?? []).map(parentCondition), ...filterCondition(access.full, scope.within)]
  const result = await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, (trx) =>
    sql<{ lowest: string | null }>`select min(${columnId(target)})::text as lowest from ${tableId(access.full)} as t${whereClause(conditions)}`.execute(trx))
  return result.rows[0]?.lowest ?? undefined
}

const bound = (model: ResourceModel, fieldName: string, value: string) =>
  model.fields[fieldName]?.type === 'date' ? value.slice(0, 10) : value

export type RangeParams = { range?: keyof typeof rangeMs | 'all'; from?: string; to?: string }

/**
 * The span a series of `field` covers: `from` and `to`, else the `range` up to now, `all` from the earliest row. A
 * relative range of a date field runs over the days of `timeZone`, the viewer's today included.
 */
export const seriesRange = async (deps: Deps, access: RequestAccess, field: string, params: RangeParams, timeZone: string, scope: Scope) => {
  const { model } = access
  const type = model.fields[field]?.type
  const now = Date.now()
  const to = params.to ?? rangeEnd(type, now, timeZone)
  if (params.from) return { from: bound(model, field, params.from), to: bound(model, field, to) }
  const range = params.range ?? '30d'
  if (range !== 'all') return { from: rangeStart(type, now - rangeMs[range], timeZone), to: bound(model, field, to) }
  const lowest = await earliest(deps, access, field, scope)
  return lowest ? { from: bound(model, field, lowest), to: bound(model, field, to) } : undefined
}

/** Row counts per calendar bucket of a date or timestamp field, empty buckets included. */
export const timeSeries = async (deps: Deps, entry: Entry, session: Session, input: unknown, within?: FilterExpr) => {
  const params = parseParams(seriesParams, input)
  const { access, model, filter: checked, scope } = await scoped(deps, entry, session, params.filter, within)
  // A hidden field is refused exactly like an unknown one
  if (!model.fields[params.field]) throw badRequest('invalid-parameter', `Unknown field "${params.field}"`, { errors: [{ parameter: 'field', message: 'Unknown field' }] })
  const timeZone = params.time_zone ?? 'UTC'
  const range = await seriesRange(deps, access, params.field, params, timeZone, scope)
  const points = range
    ? await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, (trx) =>
        series(trx, model, params.field, { range, granularity: params.granularity as Granularity, timeZone, ...(checked && { filter: checked }), scope }))
    : []
  return { field: params.field, granularity: params.granularity, time_zone: timeZone, points }
}

/** Equal-width buckets between the filtered minimum and maximum of a numeric field. */
export const numericHistogram = async (deps: Deps, entry: Entry, session: Session, input: unknown, within?: FilterExpr) => {
  const params = parseParams(histogramParams, input)
  const { model, filter: checked, scope } = await scoped(deps, entry, session, params.filter, within)
  const result = await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, (trx) =>
    histogram(trx, model, params.field, checked, params.buckets, scope))
  return { field: params.field, ...result }
}
