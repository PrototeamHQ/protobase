import { sql, type RawBuilder } from 'kysely'
import type { Deps } from './deps'
import { blockedDelete } from './blocked-delete'
import { isDatabaseError } from './error-handler'
import { ifMatchCheckable, ifMatchCondition } from './etag'
import { anyHookApplies } from './hook-scope'
import { stored } from './records'
import { targetFilter, type RequestAccess } from './request-access'
import { actorSettings, sessionActor } from './changes/actor'
import { filterCondition, keyConditions, returningList, scopeConditions, tableId, whereClause } from './sql-parts'
import { tenantScope } from './tenant'
import { actorMessage, writeBatch } from './transactions'
import { validateFields } from './validate-body'
import { withAuthor } from './author'
import { orderLockQueries } from './batch/order-lock'
import { insertStatement, updateStatement, deleteStatement } from './write-statements'
import { changedSinceRead, missing, presented, type WriteRequest, type WriteResult } from './write-shared'
import { createInput } from './create-input'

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
  if (request.operation === 'create') return !entry.source.preparers?.length && !full.openExisting && !resolved.rowFilter.create
  const files = Boolean(deps.files) && fields.some((field) => field.file)
  if (request.operation === 'delete') return !files && (request.ifMatch === null || ifMatchCheckable(entry, request.ifMatch))
  return request.ifMatch !== null && ifMatchCheckable(entry, request.ifMatch) && !entry.source.preparers?.length && entry.source.validators.length === 0
    && !resolved.rowFilter.update && !files && !fields.some((field) => field.type === 'mail_sender')
}

// What the batch writes, as one statement that gives the row as the caller reads it, lookup fields included, and, for
// a write `If-Match` limits, the probe that tells a record that changed from one that is missing.
type Planned = { write: RawBuilder<unknown>; probe?: RawBuilder<{ found: boolean }> }

const lookupFields = (access: RequestAccess) => Object.values(access.model.fields).filter((field) => field.lookup)

// The written row read back with its lookup fields, which read the row as `t`.
const readBack = (access: RequestAccess, statement: RawBuilder<unknown>, lookups = lookupFields(access)) =>
  sql`with written as (${statement}) select ${returningList(access.entry, [...Object.values(access.full.fields), ...lookups])} from written as t`

const plan = async (access: RequestAccess, request: WriteRequest): Promise<Planned> => {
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
    // Nothing to change: the record as it is, under the same conditions
    const statement = Object.keys(values).length === 0
      ? sql`select t.* from ${tableId(full)} as t${whereClause([...scopeConditions(full, tenant), ...keyConditions(full, request.key), ...target])}`
      : updateStatement(entry, request.key, tenant, values, sql`t.*`, target)
    return { write: readBack(access, statement), ...(probe && { probe }) }
  }
  // A deleted row's lookup fields are read only while it stays, soft deleted
  return { write: readBack(access, deleteStatement(entry, request.key, tenant, sql`t.*`, target), full.softDelete ? undefined : []), ...(probe && { probe }) }
}

/**
 * A write `batchable` accepts, in one round trip: the writer's settings and message, the order locks `locks`, then the
 * write itself, its tenant scope, row filter and `If-Match` in its `where`, read back with its lookup fields. A write
 * that finds no row answers 412 when the record is there but changed, 404 otherwise.
 */
export const oneBatchWrite = async (deps: Deps, access: RequestAccess, request: WriteRequest, locks: string[]): Promise<WriteResult> => {
  const planned = await plan(access, request)
  const lockQueries = orderLockQueries(locks)
  const statements = [actorMessage(sessionActor(access.session)), ...lockQueries, planned.write, ...(planned.probe ? [planned.probe] : [])]
  const results = await writeBatch(deps.db, deps.statementTimeoutMs, statements, actorSettings(deps, access.session)).catch(async (error: unknown) => {
    // Other records still point at it: say which, as far as the caller may know
    if (request.operation === 'delete' && isDatabaseError(error) && error.code === '23503') throw await blockedDelete(deps, access, error)
    throw error
  })
  const written = 1 + lockQueries.length
  const raw = results[written]!.rows[0] as Record<string, unknown> | undefined
  if (!raw) throw (results[written + 1]?.rows[0] as { found: boolean } | undefined)?.found ? changedSinceRead() : missing(access.entry)
  const lookups = request.operation === 'delete' && !access.full.softDelete ? [] : lookupFields(access)
  const record = (await stored(access.entry, raw, { fields: [...Object.values(access.full.fields), ...lookups], etagFields: Object.keys(access.model.fields) }))!
  return presented(access, record)
}
