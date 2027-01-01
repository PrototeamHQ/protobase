import { sql, type RawBuilder } from 'kysely'
import { batchEachQuery } from '@protobase/query'
import type { Deps } from './deps'
import { blockedDelete } from './blocked-delete'
import { isDatabaseError } from './error-handler'
import { ifMatchCheckable, ifMatchCondition } from './etag'
import { anyHookApplies } from './hook-scope'
import { stored } from './records'
import { fetchReadable } from './fetch-readable'
import { hasFileChildren } from './files/child-files'
import { targetFilter, type RequestAccess } from './request-access'
import { actorSettings, sessionActor } from './changes/actor'
import { filterCondition, keyConditions, returningList, scopeConditions, tableId, whereClause } from './sql-parts'
import { tenantScope } from './tenant'
import type { TenantValue } from './types'
import { actorMessage, writeBatch } from './transactions'
import { validateFields } from './validate-body'
import { withAuthor } from './author'
import { orderLockQueries } from './batch/order-lock'
import { insertStatement, updateStatement, deleteStatement } from './write-statements'
import { changedSinceRead, changedWhileWriting, denied, firstKeyField, NeedsTransaction, missing, presented, type WriteRequest, type WriteResult } from './write-shared'
import { createInput } from './create-input'
import { noteWrittenKey, parentChanged, parentRewritten, ranksAbove, refusedAsWritten, refusedCheck } from './write-checks'
import { rankRefusal } from './rank-check'

/**
 * Whether a write can go to the database as one batch (`oneBatchWrite`): nothing it checks in code needs the stored
 * record or the row as written, and no hook or `.prepare()` works in its transaction. Any other write reads first, in
 * its own transaction (`writeIn`).
 */
export const batchable = (deps: Deps, access: RequestAccess, request: WriteRequest) => {
  const { entry, full, resolved } = access
  const fields = Object.values(full.fields)
  if (request.operation === 'undelete' || resolved.recordChecks.includes(request.operation)) return false
  if (anyHookApplies(deps.hooks, full) || full.parents?.length || full.position?.after || fields.some((field) => field.encrypted)) return false
  // A new record's lookup fields are read after its insert, by a key the batch cannot know before
  if (request.operation === 'create') return !entry.source.preparers?.length && !full.openExisting && !resolved.rowFilter.create && lookupFields(access).length === 0
  const files = Boolean(deps.files) && fields.some((field) => field.file)
  if (request.operation === 'delete') return !files && !hasFileChildren(deps.registry, full) && (request.ifMatch === null || ifMatchCheckable(entry, request.ifMatch))
  return request.ifMatch !== null && ifMatchCheckable(entry, request.ifMatch) && !entry.source.preparers?.length && entry.source.validators.length === 0
    && !resolved.rowFilter.update && !files && !fields.some((field) => field.type === 'mail_sender' || field.relation?.picks)
}

/**
 * What a batch writes, as one statement that gives the written row; the checks before and after it (`write-checks.ts`);
 * the read of its lookup fields after it, which then see everything the write changed, its own table and what its
 * triggers wrote included; and, for a write a version limits, the probe that tells a record that changed from one that
 * is missing.
 */
export type Planned = { before?: RawBuilder<unknown>[]; write: RawBuilder<unknown>; after?: RawBuilder<unknown>[]; lookups?: RawBuilder<unknown>; probe?: RawBuilder<{ found: boolean }> }

export const lookupFields = (access: RequestAccess) => Object.values(access.model.fields).filter((field) => field.lookup)

/** The written row, with its ETag column's text; with `noted`, its key is left for `checkWritten`. */
export const readBack = (access: RequestAccess, statement: RawBuilder<unknown>, noted = false) =>
  sql`with written as (${statement}) select ${returningList(access.entry)} from written as t${noted ? sql` where ${noteWrittenKey(access.entry)}` : sql``}`

/** The lookup fields of the record `key` addresses once the write is done, soft deleted or not, as a read of it gives them. */
export const lookupsAfter = (access: RequestAccess, key: readonly (string | number)[], tenant: TenantValue | undefined) => {
  const lookups = lookupFields(access)
  if (lookups.length === 0) return
  const { full } = access
  return sql`select ${returningList(access.entry, lookups)} from ${tableId(full)} as t${whereClause([...scopeConditions(full, tenant, 'show'), ...keyConditions(full, key)])}`
}

const plan = async (deps: Deps, access: RequestAccess, request: WriteRequest): Promise<Planned> => {
  const { entry, full } = access
  const tenant = tenantScope(entry, access.session)?.tenantValue
  if (request.operation === 'create') {
    const { values, tenantValues } = await createInput(access, request.body)
    return { write: readBack(access, insertStatement(entry, { ...withAuthor(access, values), ...tenantValues }, sql`*`)) }
  }
  if (request.operation === 'undelete') throw new Error('An undelete is never sent as one batch')
  const operation = request.operation === 'update' ? 'update' : 'delete'
  const allowed = filterCondition(full, targetFilter(access, operation))
  const precondition = request.ifMatch === null ? [] : ifMatchCondition(entry, request.ifMatch)
  const target = [...allowed, ...precondition]
  const probe = precondition.length === 0 ? undefined : sql<{ found: boolean }>`select exists (select from ${tableId(full)} as t${whereClause([...scopeConditions(full, tenant), ...keyConditions(full, request.key), ...allowed])}) as found`
  if (request.operation === 'update') {
    const values = validateFields(access, 'update', request.body)
    // Nothing to change answers the record as a GET would, so a record-level read rule decides on it first, in its own read
    if (Object.keys(values).length === 0 && access.resolved.recordChecks.includes('read')) {
      const readable = await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, (each) => fetchReadable(each, access, request.key, 'hide', { fields: [firstKeyField(access)] }))
      if (!readable) throw missing(entry)
    }
    // Nothing to change: the record as it is, under the same conditions
    const statement = Object.keys(values).length === 0
      ? sql`select t.* from ${tableId(full)} as t${whereClause([...scopeConditions(full, tenant), ...keyConditions(full, request.key), ...target])}`
      : updateStatement(entry, request.key, tenant, values, sql`t.*`, target)
    // An update that changes the key leaves the record at its new one
    const key = full.primaryKey.map((name, i) => (Object.hasOwn(values, name) ? values[name] : request.key[i]) as string | number)
    const lookups = lookupsAfter(access, key, tenant)
    return { write: readBack(access, statement), ...(lookups && { lookups }), ...(probe && { probe }) }
  }
  // A deleted row's lookup fields are read only while it stays, soft deleted
  const lookups = full.softDelete ? lookupsAfter(access, request.key, tenant) : undefined
  return { write: readBack(access, deleteStatement(entry, request.key, tenant, sql`t.*`, target)), ...(lookups && { lookups }), ...(probe && { probe }) }
}

/**
 * A write `batchable` accepts, in one round trip: the writer's settings and message, the order locks `locks`, then the
 * write itself, its tenant scope, row filter and `If-Match` in its `where`, read back, then its lookup fields. A write
 * that finds no row answers 412 when the record is there but changed, 404 otherwise.
 */
export const oneBatchWrite = async (deps: Deps, access: RequestAccess, request: WriteRequest, locks: string[]): Promise<WriteResult> =>
  sendPlanned(deps, access, request, await plan(deps, access, request), locks, changedSinceRead)

/**
 * Sends `planned` as one batch after the writer's settings and message and the order locks `locks`, and gives the
 * record as written. A write that finds no row answers `changed()` when the probe finds the record, 404 otherwise; a
 * check that fails answers as the same check did in code.
 */
export const sendPlanned = async (deps: Deps, access: RequestAccess, request: WriteRequest, planned: Planned, locks: string[], changed: () => Error): Promise<WriteResult> => {
  const lockQueries = orderLockQueries(locks)
  const before = [actorMessage(sessionActor(access.session)), ...lockQueries, ...(planned.before ?? [])]
  const after = [...(planned.after ?? []), ...(planned.lookups ? [planned.lookups] : [])]
  const statements = [...before, planned.write, ...after, ...(planned.probe ? [planned.probe] : [])]
  const results = await writeBatch(deps.db, deps.statementTimeoutMs, statements, actorSettings(deps, access.session)).catch(async (error: unknown) => {
    const refused = refusedCheck(error)
    if (refused === ranksAbove) throw rankRefusal(access, error)
    if (refused === parentChanged) throw changedWhileWriting()
    if (refused === parentRewritten) throw new NeedsTransaction()
    if (refused) throw denied(access.entry, refused === refusedAsWritten ? `leave in that state (${request.operation})` : request.operation)
    // Other records still point at it: say which, as far as the caller may know
    if (request.operation === 'delete' && isDatabaseError(error) && error.code === '23503') throw await blockedDelete(deps, access, error)
    throw error
  })
  const written = before.length
  const raw = results[written]!.rows[0] as Record<string, unknown> | undefined
  const probed = results[statements.length - 1]!.rows[0] as { found?: boolean } | undefined
  if (!raw) throw planned.probe && probed?.found ? changed() : missing(access.entry)
  const record = (await stored(access.entry, raw, { etagFields: Object.keys(access.model.fields) }))!
  const looked = planned.lookups && (await stored(access.entry, results[statements.length - 1 - (planned.probe ? 1 : 0)]!.rows[0] as Record<string, unknown> | undefined, { fields: lookupFields(access) }))
  return presented(access, { ...record, record: { ...record.record, ...looked?.record } }, deps.db)
}
