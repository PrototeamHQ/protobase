import { actorSettings, sessionActor, wakeDispatch } from '../changes/actor'
import { runCommitChecks, type CommitCheck } from '../commit-checks'
import type { Deps } from '../deps'
import { problemOf } from '../error-handler'
import { once, type Idempotency } from '../idempotency'
import { HttpProblem, badRequest, notFound } from '../problem'
import type { Entry } from '../registry'
import { requestAccess, requireOperation, type RequestAccess } from '../request-access'
import { scheduleRemovedFiles } from '../files/attach'
import type { ScheduledDelete } from '../files/cleanup-schedule'
import { writeTransaction } from '../transactions'
import type { Row, Session } from '../types'
import { pickFields } from '../rows'
import { keyOf, lookedUp, presentedAll } from '../write-shared'
import { checkBeforeWrite, writeIn } from '../write-pipeline'
import { hasRef, resolveData, resolveKey, type Created } from './refs'
import { moveIn, moveList, type MoveList } from './move'
import { lockOrders, orderLockName, writeOrderLocks } from './order-lock'
import { checkOrderField, reorderIn, type NumberedResult } from './reorder'
import type { BatchOperation } from './schema'
import { declaredCheckProblem, seenBy, withDeclaredChecks, type FieldSeen } from '../declared-checks'

export type BatchResult =
  | { op: 'create'; resource: string; ref?: string; record: Row; etag: string }
  | { op: 'update'; resource: string; record: Row; etag: string }
  | { op: 'delete'; resource: string; deleted: true }
  | { op: 'reorder'; resource: string; records: NumberedResult[] }
  | { op: 'move'; resource: string; records: NumberedResult[] }

const entryOf = (deps: Deps, name: string): Entry => {
  const entry = deps.registry.find(name)
  if (!entry) throw notFound(`There is no resource "${name}"`)
  return entry
}

// A failure keeps its problem, a declared database check's included, and says which operation it was.
const atOperation = (deps: Deps, error: unknown, index: number, operation: BatchOperation, seen: FieldSeen) => {
  const known = declaredCheckProblem(deps.registry, error, seen) ?? problemOf(error)
  if (!known) throw error
  return new HttpProblem(known.status, known.slug, known.title, known.detail, { ...known.extras, operation: index, op: operation.op, resource: operation.resource }, known.headers)
}

/**
 * Runs the operations in order inside ONE transaction, each through the normal write pipeline (validation, access with row
 * filters and record-level rules, tenant, ETags, hooks), after the checks that come before it. Any failure rolls the
 * whole batch back and names the failing operation. With `idempotency`, a batch repeated with its key writes nothing and
 * returns the results of the one that committed.
 */
export const runBatch = async (given: Deps, session: Session, operations: BatchOperation[], idempotency?: Idempotency): Promise<BatchResult[]> => {
  const commitChecks: CommitCheck[] = []
  const deps = { ...given, commitChecks }
  const refs = operations.flatMap((operation) => (operation.op === 'create' && operation.ref ? [operation.ref] : []))
  if (new Set(refs).size !== refs.length) throw badRequest('invalid-parameter', 'Each create may use a ref name once')
  const accesses = new Map<string, RequestAccess>()
  const accessFor = async (entry: Entry) => {
    const known = accesses.get(entry.name)
    if (known) return known
    const access = await requestAccess(deps, entry, session)
    accesses.set(entry.name, access)
    return access
  }
  // A declared check's message names its field only to a caller who sees it
  const seen = seenBy((resource) => accesses.get(resource))

  const lists = new Map<number, MoveList>()
  // The order locks the moves and reorders take, each only once its field may be ordered by, and those of the creates and
  // updates that set a hand-order field (see `writeOrderLocks`), all before the first write
  const locks: string[] = []
  for (const [index, operation] of operations.entries()) {
    if (operation.op === 'delete') continue
    const order = async () => {
      const access = await accessFor(entryOf(deps, operation.resource))
      if (operation.op === 'create' || operation.op === 'update') {
        requireOperation(access, operation.op)
        locks.push(...writeOrderLocks(access, operation.data))
        return
      }
      checkOrderField(access, operation.field)
      locks.push(orderLockName(access, operation.field))
      if (operation.op === 'move') lists.set(index, await moveList(deps, access, operation.field, operation.filter))
    }
    await order().catch((error: unknown) => {
      throw atOperation(deps, error, index, operation, seen)
    })
  }

  // The checks that need the network or a connection of their own run before the transaction opens, once the caller may
  // do every create and update, so nobody else has the server look up a host. Each failure is named by its operation.
  for (const [index, operation] of operations.entries()) {
    if (operation.op !== 'create' && operation.op !== 'update') continue
    await checkBeforeWrite(deps, { resource: operation.resource, operation: operation.op, body: operation.data }).catch((error: unknown) => {
      throw atOperation(deps, error, index, operation, seen)
    })
  }

  const removed: ScheduledDelete[] = []
  // A check deferred to the commit refuses the whole batch, as its 400
  const written = await withDeclaredChecks(deps.registry, () => writeTransaction(deps.db, deps.statementTimeoutMs, (trx) => once(trx, idempotency, async () => {
    await lockOrders(trx, locks)
    const created = new Map<string, Created>()
    const results: BatchResult[] = []
    // Each create's and update's record, presented once the batch wrote them all, each resource's reader fields at once
    const later: Array<{ access: RequestAccess; result: Extract<BatchResult, { record: Row }> }> = []
    for (const [index, operation] of operations.entries()) {
      try {
        const entry = entryOf(deps, operation.resource)
        const access = await accessFor(entry)
        if (operation.op === 'create') {
          const body = resolveData(created, operation.data)
          if (hasRef(operation.data)) await checkBeforeWrite(deps, { resource: entry.name, operation: 'create', body })
          const written = await writeIn(trx, deps, access, { operation: 'create', body }, removed, lookedUp)
          // A later operation points only at fields the caller reads: the record as stored holds every column
          if (operation.ref) created.set(operation.ref, { entry, key: keyOf(access, written.record), record: pickFields(written.record, Object.keys(access.model.fields)) })
          const result = { op: 'create' as const, resource: entry.name, ...(operation.ref && { ref: operation.ref }), ...written }
          results.push(result)
          later.push({ access, result })
        } else if (operation.op === 'update') {
          const body = resolveData(created, operation.data)
          if (hasRef(operation.data)) await checkBeforeWrite(deps, { resource: entry.name, operation: 'update', body })
          const written = await writeIn(trx, deps, access, { operation: 'update', key: resolveKey(created, entry, operation.key), body, ifMatch: operation.etag ?? null }, removed, lookedUp)
          const result = { op: 'update' as const, resource: entry.name, ...written }
          results.push(result)
          later.push({ access, result })
        } else if (operation.op === 'delete') {
          await writeIn(trx, deps, access, { operation: 'delete', key: resolveKey(created, entry, operation.key), ifMatch: operation.etag ?? null }, removed)
          results.push({ op: 'delete', resource: entry.name, deleted: true })
        } else if (operation.op === 'move') {
          const resolve = (key: typeof operation.key | null) => (key === null ? null : resolveKey(created, entry, key))
          const input = { field: operation.field, key: resolve(operation.key)!, after: resolve(operation.after), before: operation.before === undefined ? undefined : resolve(operation.before) }
          results.push({ op: 'move', resource: entry.name, records: await moveIn(trx, deps, access, input, lists.get(index)!, removed) })
        } else {
          const keys = operation.keys.map((key) => resolveKey(created, entry, key))
          const records = await reorderIn(trx, deps, access, { field: operation.field, keys, etags: operation.etags ?? {}, start: operation.start ?? 1 }, removed)
          results.push({ op: 'reorder', resource: entry.name, records })
        }
      } catch (error) {
        throw atOperation(deps, error, index, operation, seen)
      }
    }
    for (const access of new Set(later.map((entry) => entry.access))) {
      const mine = later.filter((entry) => entry.access === access)
      const shown = await presentedAll(access, mine.map(({ result }) => result), trx)
      for (const [at, { result }] of mine.entries()) Object.assign(result, shown[at])
    }
    await runCommitChecks(trx, commitChecks)
    return results
  }), actorSettings(deps, session), sessionActor(session)), seen)
  await scheduleRemovedFiles(deps, removed)
  wakeDispatch(deps)
  return written
}

