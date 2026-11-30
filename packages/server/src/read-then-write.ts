import { sql, type Expression, type RawBuilder, type SqlBool } from 'kysely'
import { batchEachQuery } from '@protobase/query'
import type { Deps } from './deps'
import type { Row, TenantValue } from './types'
import { anyVersion, ifMatchCondition } from './etag'
import { anyHookApplies } from './hook-scope'
import { HttpProblem } from './problem'
import { fetchRecord, type StoredRecord } from './records'
import { andFilters, targetFilter, type RequestAccess } from './request-access'
import { pickFields } from './rows'
import { filterCondition, keyConditions, scopeConditions, tableId, whereClause } from './sql-parts'
import { tenantScope } from './tenant'
import { withAuthor } from './author'
import { checkMailSenders } from './personal-mail/check-mail-senders'
import { attachFiles } from './files/attach'
import { checkRules, validateFields } from './validate-body'
import { createInput } from './create-input'
import { insertStatement, updateStatement, deleteStatement } from './write-statements'
import { checkBefore, checkWritten } from './write-checks'
import { lookupFields, lookupsAfter, readBack, sendPlanned, type Planned } from './one-batch-write'
import { changedSinceRead, checkPrecondition, decide, missing, presented, type WriteRequest, type WriteResult } from './write-shared'

/**
 * Whether a write `batchable` refuses can still go to the database as at most one read and one write batch
 * (`readThenWrite`): what it decides in code rests on the stored record and the input alone, and an update or delete
 * can guard its write with the ETag column as read. Parents, a position with `after`, hooks, `.prepare()`, encrypted
 * fields and files in a file store decide on other rows or work in the write's transaction, so those keep it, and so
 * do undelete, `.openExisting()` and a create with lookup fields.
 */
export const readsFirst = (deps: Deps, access: RequestAccess, request: WriteRequest) => {
  const { entry, full } = access
  const fields = Object.values(full.fields)
  if (request.operation === 'undelete') return false
  if (anyHookApplies(deps.hooks, full) || full.parents?.length || full.position?.after || entry.source.preparers?.length) return false
  if (fields.some((field) => field.encrypted) || (deps.files && fields.some((field) => field.file))) return false
  if (request.operation === 'create') return !full.openExisting && lookupFields(access).length === 0
  return entry.etag !== undefined
}

/** The answer to a write without a version of its own (none, or `*`) whose record changed between its read and write. */
export const changedWhileWriting = () =>
  new HttpProblem(409, 'changed-while-writing', 'Conflict', 'The record changed while this write was being checked; read it again and retry')

const tenantKey = (access: RequestAccess) => tenantScope(access.entry, access.session)?.tenantValue

// A create reads nothing: its rules decide on the input, and the filters they give are checked on the row as written.
const planCreate = async (access: RequestAccess, body: unknown, tenant: TenantValue | undefined): Promise<Planned> => {
  const { values, tenantValues } = await createInput(access, body)
  const row = { ...withAuthor(access, values), ...tenantValues }
  const filter = await decide(access, 'create', undefined, row)
  const after = checkWritten(access.entry, tenant, andFilters([access.resolved.rowFilter.create, filter]))
  return { write: readBack(access, insertStatement(access.entry, row, sql`*`), after.length > 0), after }
}

type Stored = { read: StoredRecord; current: Row; guarded: Expression<SqlBool>[]; probe: RawBuilder<{ found: boolean }> }

/**
 * The record an update or delete targets, in one read-only batch, under the caller's tenant and row filters, with its
 * lookup fields for an update that changes nothing (`current` leaves them out, for the checks); the conditions that
 * guard its write, the ETag column as read among them; and the probe that tells a record that changed from one gone.
 */
const readStored = async (deps: Deps, access: RequestAccess, request: { operation: 'update' | 'delete'; key: (string | number)[]; ifMatch: string | null }): Promise<Stored> => {
  const { entry, full } = access
  const tenant = tenantKey(access)
  const target = targetFilter(access, request.operation)
  const allowed = filterCondition(full, target)
  const own = Object.values(entry.model.fields)
  const read = await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, (each) =>
    fetchRecord(each, entry, request.key, tenant, { deleted: 'hide', ...(target && { filter: target }), fields: [...own, ...lookupFields(access)], etagFields: Object.keys(access.model.fields) }))
  if (!read) throw missing(entry)
  checkPrecondition(read, request.ifMatch, request.operation === 'update')
  return {
    read,
    current: pickFields(read.record, own.map((field) => field.name)),
    guarded: [...allowed, ...ifMatchCondition(entry, read.etag)],
    probe: sql<{ found: boolean }>`select exists (select from ${tableId(full)} as t${whereClause([...scopeConditions(full, tenant), ...keyConditions(full, request.key), ...allowed])}) as found`,
  }
}

const planDelete = async (access: RequestAccess, key: (string | number)[], stored: Stored): Promise<Planned> => {
  const { entry, full } = access
  const tenant = tenantKey(access)
  const filter = await decide(access, 'delete', stored.current)
  const lookups = full.softDelete ? lookupsAfter(access, key, tenant) : undefined
  return { before: checkBefore(entry, key, tenant, filter), write: readBack(access, deleteStatement(entry, key, tenant, sql`t.*`, stored.guarded)), probe: stored.probe, ...(lookups && { lookups }) }
}

// Undefined for an update that changes nothing.
const planUpdate = async (access: RequestAccess, request: Extract<WriteRequest, { operation: 'update' }>, stored: Stored): Promise<Planned | undefined> => {
  const { entry, full } = access
  const tenant = tenantKey(access)
  // The rules see the mail senders as they are stored.
  const checked = checkRules(access, 'update', await checkMailSenders(access, validateFields(access, 'update', request.body), stored.current), stored.current)
  const values = await attachFiles(access, checked, stored.current)
  if (Object.keys(values).length === 0) return
  const filter = await decide(access, 'update', stored.current, values)
  // An update that changes the key leaves the record at its new one
  const key = full.primaryKey.map((name, i) => (Object.hasOwn(values, name) ? values[name] : request.key[i]) as string | number)
  const after = checkWritten(entry, tenant, andFilters([access.resolved.rowFilter.update, filter]))
  const lookups = lookupsAfter(access, key, tenant)
  return {
    before: checkBefore(entry, request.key, tenant, filter),
    write: readBack(access, updateStatement(entry, request.key, tenant, values, sql`t.*`, stored.guarded), after.length > 0),
    after,
    probe: stored.probe,
    ...(lookups && { lookups }),
  }
}

/**
 * A write `readsFirst` accepts: one read-only batch reads the stored record the caller may target, the code checks it
 * as `writeIn` would (`If-Match`, `.validate()` rules, mail senders, the record-level rule), then one batch writes it,
 * guarded by its ETag column as read and followed by the checks on the row as written (`write-checks.ts`), so no row
 * is locked between the two. A record another write changed in between answers 412 when the caller sent a version,
 * otherwise 409 (`changedWhileWriting`). A create needs no read, and takes one batch.
 */
export const readThenWrite = async (deps: Deps, access: RequestAccess, request: WriteRequest, locks: string[]): Promise<WriteResult> => {
  if (request.operation === 'create') return sendPlanned(deps, access, request, await planCreate(access, request.body, tenantKey(access)), locks, changedSinceRead)
  if (request.operation === 'undelete') throw new Error('An undelete is never read, then written in two batches')
  const stored = await readStored(deps, access, { ...request, operation: request.operation })
  const planned = request.operation === 'update' ? await planUpdate(access, request, stored) : await planDelete(access, request.key, stored)
  // Nothing to change: the record as read
  if (!planned) return presented(access, stored.read)
  const changed = request.ifMatch === null || anyVersion(request.ifMatch) ? changedWhileWriting : changedSinceRead
  return sendPlanned(deps, access, request, planned, locks, changed)
}
