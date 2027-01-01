import { sql, type Expression, type RawBuilder, type SqlBool } from 'kysely'
import { batchEachQuery, parentCondition } from '@protobase/query'
import type { Deps } from './deps'
import type { Row } from './types'
import { anyVersion, ifMatchCondition } from './etag'
import { anyHookApplies } from './hook-scope'
import { fetchRecord, type StoredRecord } from './records'
import { andFilters, targetFilter, type RequestAccess } from './request-access'
import { pickFields } from './rows'
import { filterCondition, keyConditions, scopeConditions, tableId, whereClause } from './sql-parts'
import { tenantScope } from './tenant'
import { withAuthor } from './author'
import { checkMailSenders } from './personal-mail/check-mail-senders'
import { checkPicks } from './picks'
import { attachFiles } from './files/attach'
import { hasFileChildren } from './files/child-files'
import { checkRules, validateFields } from './validate-body'
import { createInput } from './create-input'
import { insertStatement, updateStatement, deleteStatement } from './write-statements'
import { checkBefore, checkWritten } from './write-checks'
import type { ParentNode } from './parent-chain'
import { parentsBefore, parentsWritten } from './parent-checks'
import { decidedTargets, decideParents, parentOfStored, readParent, readTargets } from './parent-decisions'
import { rankCheck } from './rank-check'
import { lookupFields, lookupsAfter, readBack, sendPlanned, type Planned } from './one-batch-write'
import { storedReadable } from './stored-readable'
import { changedSinceRead, changedWhileWriting, checkPrecondition, decide, missing, presented, type WriteRequest, type WriteResult } from './write-shared'

/**
 * Whether a write `batchable` refuses can still go to the database as at most one read and one write batch
 * (`readThenWrite`): what it decides in code rests on the stored record, its parents as read and the input alone, and
 * an update or delete can guard its write with the ETag column as read. Hooks, `.prepare()`, encrypted fields and files
 * in a file store work in the write's transaction, so those keep it, and so do undelete, `.openExisting()` and a create
 * with lookup fields; `parentChain` tells which parent rules keep it too.
 */
export const readsFirst = (deps: Deps, access: RequestAccess, request: WriteRequest) => {
  const { entry, full } = access
  const fields = Object.values(full.fields)
  if (request.operation === 'undelete') return false
  if (request.operation === 'delete' && hasFileChildren(deps.registry, full)) return false
  if (anyHookApplies(deps.hooks, full) || entry.source.preparers?.length) return false
  if (fields.some((field) => field.encrypted) || (deps.files && fields.some((field) => field.file))) return false
  if (request.operation === 'create') return !full.openExisting && lookupFields(access).length === 0
  return entry.etag !== undefined
}

const tenantKey = (access: RequestAccess) => tenantScope(access.entry, access.session)?.tenantValue

const readOnly = (deps: Deps) => ({ readOnly: true, timeoutMs: deps.statementTimeoutMs })

/**
 * A create reads only the parents a record-level rule decides on in code: its own rules decide on the input, and the
 * filters they give, its parents and its rank are checked on the row as written.
 */
const planCreate = async (deps: Deps, access: RequestAccess, body: unknown, chain: ParentNode[]): Promise<Planned> => {
  const tenant = tenantKey(access)
  const { values, tenantValues } = await createInput(access, body)
  const row = { ...withAuthor(access, values), ...tenantValues }
  const filter = await decide(access, 'create', undefined, row)
  const targets = decidedTargets(chain, access, [row])
  const rows = targets.length === 0 ? new Map() : await batchEachQuery(deps.db, readOnly(deps), (each) => readTargets(each, chain, targets))
  const decided = await decideParents(chain, access, 'create', targets, rows)
  const after = [
    ...checkWritten(access.entry, tenant, andFilters([access.resolved.rowFilter.create, filter])),
    ...parentsWritten(chain, access, [row], decided),
    ...rankCheck(deps, access, null),
  ]
  return { before: parentsBefore(chain, access, [row], decided), write: readBack(access, insertStatement(access.entry, row, sql`*`), after.length > 0), after }
}

type Stored = { read: StoredRecord; readable: boolean; current: Row; parents: Map<string, StoredRecord | undefined>; guarded: Expression<SqlBool>[]; probe: RawBuilder<{ found: boolean }> }

/**
 * The record an update or delete targets, in one read-only batch, under the caller's tenant and row filters, with its
 * lookup fields for an update that changes nothing (`current` leaves them out, for the checks), and in the same round
 * trip the parents it names that a record-level rule decides on in code, by field, and whether the caller reads the
 * parents every read keeps to (`access.parents`), which an update that changes nothing answers by; the conditions that
 * guard its write, the ETag column as read among them; and the probe that tells a record that changed from one gone.
 */
const readStored = async (deps: Deps, access: RequestAccess, chain: ParentNode[], request: { operation: 'update' | 'delete'; key: (string | number)[]; ifMatch: string | null }): Promise<Stored> => {
  const { entry, full } = access
  const tenant = tenantKey(access)
  const target = targetFilter(access, request.operation)
  const allowed = filterCondition(full, target)
  const own = Object.values(entry.model.fields)
  const inCode = chain.filter((node) => node.inCode)
  const visible = access.parents.length === 0 ? undefined : sql<{ found: boolean }>`select exists (select from ${tableId(full)} as t${whereClause([...scopeConditions(full, tenant), ...keyConditions(full, request.key), ...access.parents.map(parentCondition)])}) as found`
  const [read, readable, ...parents] = await batchEachQuery(deps.db, readOnly(deps), (each) => Promise.all([
    fetchRecord(each, entry, request.key, tenant, { deleted: 'hide', ...(target && { filter: target }), fields: [...own, ...lookupFields(access)], etagFields: Object.keys(access.model.fields) }),
    visible ? visible.execute(each).then((result) => result.rows[0]!.found) : true,
    ...inCode.map((node) => readParent(each, node, parentOfStored(access, node.field, request.key))),
  ]))
  if (!read) throw missing(entry)
  checkPrecondition(read, request.ifMatch, request.operation === 'update')
  return {
    read,
    readable: readable as boolean,
    current: pickFields(read.record, own.map((field) => field.name)),
    parents: new Map(inCode.map((node, i) => [node.field, parents[i]])),
    guarded: [...allowed, ...ifMatchCondition(entry, read.etag)],
    probe: sql<{ found: boolean }>`select exists (select from ${tableId(full)} as t${whereClause([...scopeConditions(full, tenant), ...keyConditions(full, request.key), ...allowed])}) as found`,
  }
}

// The parents of the stored record a record-level rule decides on, decided from their rows as read.
const storedParents = (chain: ParentNode[], access: RequestAccess, operation: string, stored: Stored) => {
  const targets = decidedTargets(chain, access, [stored.current])
  return decideParents(chain, access, operation, targets, new Map(targets.map((target) => [target.key, stored.parents.get(target.field)])))
}

const planDelete = async (access: RequestAccess, key: (string | number)[], stored: Stored, chain: ParentNode[]): Promise<Planned> => {
  const { entry, full } = access
  const tenant = tenantKey(access)
  const filter = await decide(access, 'delete', stored.current)
  const decided = await storedParents(chain, access, 'delete', stored)
  const lookups = full.softDelete ? lookupsAfter(access, key, tenant) : undefined
  return { before: [...checkBefore(entry, key, tenant, stored.guarded, filter), ...parentsBefore(chain, access, [stored.current], decided)], write: readBack(access, deleteStatement(entry, key, tenant, sql`t.*`, stored.guarded)), probe: stored.probe, ...(lookups && { lookups }) }
}

// Undefined for an update that changes nothing.
const planUpdate = async (deps: Deps, access: RequestAccess, request: Extract<WriteRequest, { operation: 'update' }>, stored: Stored, chain: ParentNode[]): Promise<Planned | undefined> => {
  const { entry, full } = access
  const tenant = tenantKey(access)
  // The rules see the mail senders as they are stored.
  const checked = checkRules(access, 'update', await checkPicks(access, await checkMailSenders(access, validateFields(access, 'update', request.body), stored.current), stored.current), stored.current)
  const values = await attachFiles(access, checked, stored.current)
  // Nothing to write, so no parent to check, as `planUpdate` in `write-update.ts` checks them only for a write: an update
  // that changes nothing does nothing at all, and answers the record its stored read, under the caller's tenant and row
  // filters, gave (`tests/parent-access.test.ts`, "does nothing at all for an update that changes nothing")
  if (Object.keys(values).length === 0) return
  const filter = await decide(access, 'update', stored.current, values)
  const decided = await storedParents(chain, access, 'update', stored)
  // An update that changes the key leaves the record at its new one
  const key = full.primaryKey.map((name, i) => (Object.hasOwn(values, name) ? values[name] : request.key[i]) as string | number)
  const rank = full.position?.field
  // The parents it leaves and moves to
  const parentRecords = [stored.current, { ...stored.current, ...values }]
  const after = [
    ...checkWritten(entry, tenant, andFilters([access.resolved.rowFilter.update, filter])),
    // The parent it moves to, as written
    ...parentsWritten(chain, access, parentRecords, decided),
    ...(rank && Object.hasOwn(values, rank) ? rankCheck(deps, access, stored.current[rank]) : []),
  ]
  const lookups = lookupsAfter(access, key, tenant)
  return {
    before: [...checkBefore(entry, request.key, tenant, stored.guarded, filter), ...parentsBefore(chain, access, parentRecords, decided)],
    write: readBack(access, updateStatement(entry, request.key, tenant, values, sql`t.*`, stored.guarded), after.length > 0),
    after,
    probe: stored.probe,
    ...(lookups && { lookups }),
  }
}

/**
 * A write `readsFirst` accepts, with the parent rules `parentChain` gives: one read-only batch reads the stored record
 * the caller may target and the parents a record-level rule decides on, the code checks them as `writeIn` would
 * (`If-Match`, `.validate()` rules, mail senders, the record-level rules), then one batch writes it, guarded by its
 * ETag column as read, its parents checked and locked before it (`parent-checks.ts`) and the checks on the row as
 * written after it (`write-checks.ts`, `rank-check.ts`), so no row is locked between the two. A record or parent
 * another write changed in between answers 412 when the caller sent a version for the record, otherwise 409
 * (`changedWhileWriting`). A create reads only parents decided in code, and otherwise takes one batch.
 */
export const readThenWrite = async (deps: Deps, access: RequestAccess, request: WriteRequest, locks: string[], chain: ParentNode[]): Promise<WriteResult> => {
  if (request.operation === 'create') return sendPlanned(deps, access, request, await planCreate(deps, access, request.body, chain), locks, changedSinceRead)
  if (request.operation === 'undelete') throw new Error('An undelete is never read, then written in two batches')
  const stored = await readStored(deps, access, chain, { ...request, operation: request.operation })
  const planned = request.operation === 'update' ? await planUpdate(deps, access, request, stored, chain) : await planDelete(access, request.key, stored, chain)
  // Nothing to change: the record as read, when a GET of it would answer it
  if (!planned) {
    if (!(await storedReadable(deps, access, request.key, stored))) throw missing(access.entry)
    return presented(access, stored.read, deps.db)
  }
  const changed = request.ifMatch === null || anyVersion(request.ifMatch) ? changedWhileWriting : changedSinceRead
  return sendPlanned(deps, access, request, planned, locks, changed)
}
