import type { Db } from '@protobase/query'
import { runCommitChecks, type CommitCheck } from './commit-checks'
import type { Deps } from './deps'
import { blockedDelete } from './blocked-delete'
import { insertOrOpen } from './open-existing'
import { isDatabaseError } from './error-handler'
import { deletesOf, scheduleRemovedFiles } from './files/attach'
import { childFiles } from './files/child-files'
import type { ScheduledDelete } from './files/cleanup-schedule'
import { badRequest, HttpProblem } from './problem'
import { bindingOf, pendingBinding } from './encryption/binding'
import { encryptedValuesOf, hasEncryptedValues, sealValues } from './encryption/seal-values'
import { deleteRecord, fetchRecord, restoreRecord, updateRecord, type Shape, type StoredRecord } from './records'
import { requestAccess, requireOperation, targetFilter, type FilledForm, type RequestAccess } from './request-access'
import { tenantScope } from './tenant'
import { actorSettings, sessionActor, wakeDispatch } from './changes/actor'
import { writeTransaction } from './transactions'
import type { Row, Session, WriteCheck } from './types'
import { applyUpdate, planUpdate } from './write-update'
import { NeedsTransaction, assertWritten, checkParents, checkPrecondition, decide, denied, firstKeyField, grantMove, keyOf, missing, notifier, shown, type Present, type WriteRequest, type WriteResult } from './write-shared'
import { checkRankAfter } from './rank-after'
import { withAuthor } from './author'
import type { Entry } from './registry'
import { lockOrders, writeOrderLocks } from './batch/order-lock'
import { seenBy, withDeclaredChecks } from './declared-checks'
import { prepareValues } from './prepare-values'
import { createInput } from './create-input'
import { batchable, oneBatchWrite } from './one-batch-write'
import { readsFirst, readThenWrite } from './read-then-write'
import { parentChain } from './parent-chain'
import { fetchReadable } from './fetch-readable'

export type { WriteRequest, WriteResult }

// The first write seals encrypted values under a pending binding, as the database makes the key; this update in the same
// transaction seals them again under the key as the API shows it, so no committed value stays pending.
const bindEncrypted = async (trx: Db, deps: Deps, access: RequestAccess, row: Row, inserted: StoredRecord, shape: Shape) => {
  const { entry, full } = access
  if (!hasEncryptedValues(full, row)) return inserted
  const values = sealValues(deps.encryption, full, encryptedValuesOf(full, row), (field) => bindingOf(full, field, inserted.record))
  // updateRecord's type promises a row, but a key the API shows that finds the row no more (microseconds cut) gives none
  const bound = await updateRecord(trx, entry, keyOf(access, inserted.record), tenantScope(entry, access.session)?.tenantValue, values, shape) as StoredRecord | undefined
  if (!bound) throw new Error(`A ${entry.name} record was created whose key the API cannot address, so its encrypted fields cannot be bound to it`)
  return bound
}

const create = async (trx: Db, deps: Deps, access: RequestAccess, body: unknown, removed: ScheduledDelete[], present: Present): Promise<WriteResult> => {
  const { full } = access
  const { values: input, tenantValues } = await createInput(access, body, trx)
  // The rules check what the caller sent, and again what `.prepare()` returns. The author is set after it, so a hook
  // neither returns it nor drops it.
  const values = withAuthor(access, await prepareValues(trx, access, 'create', input, tenantValues))
  const row = { ...values, ...tenantValues }
  const filter = await decide(access, 'create', undefined, row)
  // Before the insert, so a missing parent answers as an invisible one does rather than as a foreign key conflict; after
  // it, from the record as written, for a parent a default or trigger sets.
  const parents = checkParents(trx, access, 'create')
  await parents(row)
  const shape = { etagFields: Object.keys(access.model.fields) }
  const inserted = await insertOrOpen(trx, access, sealValues(deps.encryption, full, row, (field) => pendingBinding(full, field)), shape)
  const bound = await bindEncrypted(trx, deps, access, row, inserted, shape)
  const created = await assertWritten(trx, access, bound, 'create', filter)
  await parents(created.record)
  // A new record had no rank before, so any pair it ranks out of order counts
  if (full.position) await checkRankAfter(trx, deps, access, full.position.field, [{ key: keyOf(access, created.record), before: null }])
  await notifier(deps, access, removed)(trx, 'create', undefined, created.record)
  return present(trx, access, created)
}

const update = async (trx: Db, deps: Deps, access: RequestAccess, request: Extract<WriteRequest, { operation: 'update' }>, removed: ScheduledDelete[], present: Present): Promise<WriteResult> => {
  const plan = await planUpdate(trx, access, request.key, request.body, request.ifMatch)
  // Nothing to write: the record as a GET would answer it. The read above kept to the tenant and the read row filter, so
  // read parents or a record-level read rule are what a record the caller may update but not read answers 404 by
  if (Object.keys(plan.values).length === 0) {
    const narrower = access.parents.length > 0 || access.resolved.recordChecks.includes('read')
    if (narrower && !(await fetchReadable(trx, access, request.key, 'hide', { fields: [firstKeyField(access)] }))) throw missing(access.entry)
    return present(trx, access, plan.current)
  }
  const updated = await applyUpdate(trx, deps, access, request.key, plan, removed)
  const rank = access.full.position?.field
  if (rank && rank in plan.values) await checkRankAfter(trx, deps, access, rank, [{ key: keyOf(access, updated.record), before: plan.current.record[rank] }])
  return present(trx, access, updated)
}

const removeOrRestore = async (trx: Db, deps: Deps, access: RequestAccess, request: Extract<WriteRequest, { operation: 'delete' | 'undelete' }>, removed: ScheduledDelete[], present: Present): Promise<WriteResult> => {
  const { entry, full } = access
  const undelete = request.operation === 'undelete'
  if (undelete && !full.softDelete) {
    throw badRequest('undelete-unsupported', `Resource "${entry.name}" does not soft delete, so there is nothing to undelete`)
  }
  const scope = tenantScope(entry, access.session)
  const operation = undelete ? 'update' : 'delete'
  const deleted = undelete ? 'only' : 'hide'
  const target = targetFilter(access, operation)
  const shape = { etagFields: Object.keys(access.model.fields) }
  const current = await fetchRecord(trx, entry, request.key, scope?.tenantValue, { deleted, lock: true, ...(target && { filter: target }), ...shape })
  if (!current) {
    const live = undelete && (await fetchRecord(trx, entry, request.key, scope?.tenantValue, { filter: access.resolved.rowFilter.read, fields: [firstKeyField(access)] }))
    throw live ? new HttpProblem(409, 'not-deleted', 'Conflict', `This ${entry.name} record is not deleted`) : missing(entry)
  }
  checkPrecondition(current, request.ifMatch, false)
  const filter = await decide(access, operation, current.record)
  if (filter && !(await fetchRecord(trx, entry, request.key, scope?.tenantValue, { deleted, filter, fields: [firstKeyField(access)] }))) throw denied(entry, operation)
  await checkParents(trx, access, operation)(current.record)
  const notify = notifier(deps, access, removed)
  if (undelete) {
    const move = await grantMove(trx, access, current.record)
    const written = await restoreRecord(trx, entry, request.key, scope?.tenantValue, shape)
    const restored = await assertWritten(trx, access, written, 'undelete', filter, move)
    await notify(trx, 'undelete', current.record, restored.record)
    return present(trx, access, restored)
  }
  const children = await childFiles(trx, deps.registry, full, current.record)
  const gone = await deleteRecord(trx, entry, request.key, scope?.tenantValue, shape).catch(async (error: unknown) => {
    // Other records still point at it: say which, as far as the caller may know
    if (isDatabaseError(error) && error.code === '23503') throw await blockedDelete(deps, access, error)
    throw error
  })
  await notify(trx, 'delete', current.record, undefined)
  removed.push(...deletesOf(deps, children))
  return present(trx, access, gone)
}

/**
 * One write inside an open transaction, for a caller whose access is already resolved: operations and field access,
 * tenant scope, validation against the fields they may write, optimistic concurrency, row filters and record-level
 * rules checked in the database, then the hooks; a rank written by the resource's position with `after` must keep the
 * record below what it depends on (see `checkRankAfter`). The files it takes out of the row go to `removed`, which the
 * caller schedules for deletion once the transaction commits (`scheduleRemovedFiles`). Batches run many of these in one
 * transaction, with `present` keeping each record to present all of a resource's at once.
 */
export const writeIn = async (trx: Db, deps: Deps, access: RequestAccess, request: WriteRequest, removed: ScheduledDelete[], present: Present = shown): Promise<WriteResult> => {
  requireOperation(access, request.operation === 'undelete' ? 'update' : request.operation)
  if (request.operation === 'create') return create(trx, deps, access, request.body, removed, present)
  if (request.operation === 'update') return update(trx, deps, access, request, removed, present)
  return removeOrRestore(trx, deps, access, request, removed, present)
}

/** Runs the checks that come before a create's or update's transaction opens (`WriteCheck`) on the body as sent. */
export const checkBeforeWrite = async (deps: Deps, write: Parameters<WriteCheck>[0]) => {
  for (const check of deps.writeChecks) await check(write)
}

/**
 * The path every single write takes: resolve access once, the checks that come before the transaction, then the write
 * as one batch when nothing needs its stored record (`oneBatchWrite`), as a read, then a write batch when what it
 * decides rests on that record alone (`readThenWrite`), otherwise `writeIn` in its own transaction;
 * either with a statement timeout, under the order lock when it sets the hand-order field (see `writeOrderLocks`). The
 * caller has already authenticated `session`; `form` is the form it was filled in on, whose record the sender need not read. A write a declared database check refuses is its 400 (`withDeclaredChecks`).
 */
export const runWrite = async (given: Deps, entry: Entry, session: Session, request: WriteRequest, form?: FilledForm): Promise<WriteResult> => {
  // In a transaction that is open already, whoever opened it runs the checks before it commits.
  const checks: CommitCheck[] = []
  const deps = given.commitChecks ? given : { ...given, commitChecks: checks }
  const access = await requestAccess(deps, entry, session, form)
  requireOperation(access, request.operation === 'undelete' ? 'update' : request.operation)
  if (request.operation === 'create' || request.operation === 'update') await checkBeforeWrite(deps, { resource: entry.name, operation: request.operation, body: request.body })
  const removed: ScheduledDelete[] = []
  const locks = request.operation === 'create' || request.operation === 'update' ? writeOrderLocks(access, request.body) : []
  const send = async () => {
    // An open transaction holds the write already. A grant's parent is checked on the locked row, in one transaction too.
    const interactive = deps.db.isTransaction || form?.accepts !== undefined || (access.full.recordGrants?.parent && (request.operation === 'update' || request.operation === 'create'))
    if (!interactive && batchable(deps, access, request)) return oneBatchWrite(deps, access, request, locks)
    if (!interactive && readsFirst(deps, access, request)) {
      const chain = await parentChain(access, request)
      // A parent its own triggers changed is decided again in the transaction, on the parent as written
      const result = chain && (await readThenWrite(deps, access, request, locks, chain).catch((error: unknown) => {
        if (error instanceof NeedsTransaction) return undefined
        throw error
      }))
      if (result) return result
    }
    return writeTransaction(deps.db, deps.statementTimeoutMs, async (trx) => {
      await lockOrders(trx, locks)
      const written = await writeIn(trx, deps, access, request, removed)
      await form?.accepts?.(trx, written.record)
      await runCommitChecks(trx, checks)
      return written
    }, actorSettings(deps, session), sessionActor(session))
  }
  const result = await withDeclaredChecks(deps.registry, send, seenBy((resource) => (resource === entry.name ? access : undefined)))
  await scheduleRemovedFiles(deps, removed)
  wakeDispatch(deps)
  return result
}
