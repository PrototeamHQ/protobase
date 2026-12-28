import type { Db } from '@protobase/query'
import { fitsKeyType, type CheckedFilter, type KeyType } from '@protobase/schema'
import { maskEncrypted } from './encryption/mask-stored'
import { ifMatchSatisfied } from './etag'
import type { CommitCheck } from './commit-checks'
import type { Deps } from './deps'
import { forbidden, HttpProblem, notFound, preconditionFailed, preconditionRequired } from './problem'
import type { Entry } from './registry'
import { fetchRecord, type StoredRecord } from './records'
import { andFilters, recordDecision, type RequestAccess } from './request-access'
import { removedFiles } from './files/attach'
import type { ScheduledDelete } from './files/cleanup-schedule'
import { parentGuard } from './parent-access'
import { presentFiles } from './files/present'
import { withReaderValues } from './readers/reader-values'
import { pickFields } from './rows'
import { tenantScope } from './tenant'
import type { Row, WriteEvent } from './types'

export type WriteResult = { record: Row; etag: string }

export type WriteRequest =
  | { operation: 'create'; body: unknown }
  | { operation: 'update'; key: (string | number)[]; body: unknown; ifMatch: string | null }
  | { operation: 'delete' | 'undelete'; key: (string | number)[]; ifMatch: string | null }

export const missing = (entry: Entry) => notFound(`No ${entry.name} with this key`)

export const checkPrecondition = (current: StoredRecord, ifMatch: string | null, required: boolean) => {
  if (ifMatch === null) {
    if (required) throw preconditionRequired('Send the ETag of the record you read in an If-Match header (or * for any version)')
    return
  }
  if (!ifMatchSatisfied(ifMatch, current.etag)) throw changedSinceRead()
}

export const changedSinceRead = () => preconditionFailed('The record changed since it was read; fetch it again')

/** A write the batch path cannot decide, which runs again in its own transaction (`writeIn`). */
export class NeedsTransaction extends Error {
  constructor() {
    super('This write needs its own transaction')
  }
}

/** The answer to a write without a version of its own (none, or `*`) whose record changed between its read and write. */
export const changedWhileWriting = () =>
  new HttpProblem(409, 'changed-while-writing', 'Conflict', 'The record changed while this write was being checked; read it again and retry')

export const denied = (entry: Entry, operation: string) => forbidden('access-denied', `You may not ${operation} this ${entry.name} record`)

// Whether an input can be another spelling of the stored key: a URL's, or a char(n) without its padding. Never round a
// bigint through a JS number.
const canBeSameKey = (type: KeyType, stored: unknown, input: unknown) => {
  if (stored === input) return true
  if (stored == null || input == null) return false
  if (type === 'text') return String(stored).replace(/ +$/, '') === String(input).replace(/ +$/, '')
  if (type === 'uuid') return String(stored).toLowerCase() === String(input).toLowerCase()
  return fitsKeyType(String(stored), type) && fitsKeyType(String(input), type) && BigInt(String(stored)) === BigInt(String(input))
}

/** Refuses a move from `from`, the record as the write found it unless given; what it returns must hold for the moved record. */
export type GrantMove = (row: Row, from?: Row) => CheckedFilter | undefined

// A grant can cover both parents. Check independent permission against the locked row before it changes. An input that
// names another parent is refused before the write, so the answer never tells whether that parent exists. The row as
// stored decides the rest, such as a move by a trigger. A filtered permission must also hold after the move.
export const grantMove = async (trx: Db, access: RequestAccess, before: Row, input?: Row): Promise<GrantMove | undefined> => {
  const parent = access.full.recordGrants?.parent
  if (!parent) return
  const { columns, resource } = access.full.fields[parent]!.relation!
  const types = access.deps.registry.find(resource)!.keyTypes
  const moves = (row: Row, same: (type: KeyType, stored: unknown, value: unknown) => boolean, from = before) => Object.keys(row).some((name) => {
    const index = columns.indexOf(access.full.fields[name]!.column)
    return index >= 0 && !same(types[index]!, from[name], row[name])
  })
  const rule = await recordDecision(access, 'update', before, input, true)
  if (rule === true) return
  const allowed = rule && await fetchRecord(trx, access.entry, keyOf(access, before), tenantScope(access.entry, access.session)?.tenantValue,
    { filter: rule, fields: [firstKeyField(access)], deleted: input ? 'hide' : 'only' })
  const permitted = rule && allowed ? rule : undefined
  if (input && !permitted && moves(input, canBeSameKey)) throw denied(access.entry, 'update')
  return (row, from) => {
    if (!moves(row, (_, stored, value) => stored === value, from)) return
    if (!permitted) throw denied(access.entry, 'update')
    return permitted
  }
}

// A record-level rule decides with the stored record (and the input); a filter it returns is checked in the database.
export const decide = async (access: RequestAccess, operation: 'create' | 'update' | 'delete', record?: Row, input?: Row) => {
  if (!access.resolved.recordChecks.includes(operation)) return
  const decision = await recordDecision(access, operation, record, input)
  if (decision === false) throw denied(access.entry, operation)
  return decision === true ? undefined : decision
}

/**
 * Refuses a write whose records' parents (`.parent()`) do not give the caller the access it needs, with the same answer
 * as a refused record-level rule; each parent stays locked until the write commits.
 */
export const checkParents = (trx: Db, access: RequestAccess, operation: 'create' | 'update' | 'delete') => {
  if (!access.full.parents?.length) return async (..._records: Row[]) => {}
  const guard = parentGuard(trx, access, true)
  return async (...records: Row[]) => {
    if (!(await guard(...records))) throw denied(access.entry, operation)
  }
}

export const keyOf = (access: RequestAccess, record: Row) => access.full.primaryKey.map((name) => record[name] as string | number)

export const firstKeyField = (access: RequestAccess) => access.full.fields[access.full.primaryKey[0]!]!

// A deferred trigger can still move the record at the commit, after `assertWritten` read it. Only what those triggers
// change counts: the app's own code may have moved the record since.
const deferredMove = (access: RequestAccess, key: (string | number)[], move: GrantMove): CommitCheck => async (trx) => {
  const { fields, recordGrants } = access.full
  const { columns } = fields[recordGrants!.parent!]!.relation!
  const parent = Object.values(fields).filter((field) => !field.lookup && columns.includes(field.column))
  const tenant = tenantScope(access.entry, access.session)?.tenantValue
  const read = () => fetchRecord(trx, access.entry, key, tenant, { deleted: 'show', fields: parent })
  const before = await read()
  return async () => {
    if (!before) return
    const after = await read()
    const filter = after && move(after.record, before.record)
    if (!after || (filter && !(await fetchRecord(trx, access.entry, key, tenant, { deleted: 'show', filter, fields: [firstKeyField(access)] })))) throw denied(access.entry, 'update')
  }
}

// Row filters and record-level filters are checked in the database against the row as written, with the same semantics as
// reads; a miss throws, which rolls the write back.
export const assertWritten = async (trx: Db, access: RequestAccess, written: StoredRecord, operation: 'create' | 'update' | 'undelete', decision?: CheckedFilter, move?: GrantMove) => {
  const filter = andFilters([access.resolved.rowFilter[operation === 'undelete' ? 'update' : operation], decision])
  // RETURNING precedes any writes an AFTER trigger makes. Use the same read for the final parent.
  const persisted = access.full.recordGrants?.parent
  if (!filter && !persisted) return written
  const key = keyOf(access, written.record)
  const tenant = tenantScope(access.entry, access.session)?.tenantValue
  const fields = [firstKeyField(access)]
  const visible = await fetchRecord(trx, access.entry, key, tenant, { filter, ...(persisted ? { etagFields: Object.keys(access.model.fields) } : { fields }) })
  if (!visible) throw denied(access.entry, `leave in that state (${operation})`)
  const independent = move?.(visible.record)
  if (independent && !(await fetchRecord(trx, access.entry, key, tenant, { filter: independent, fields }))) throw denied(access.entry, 'update')
  if (move) access.deps.commitChecks!.push(deferredMove(access, key, move))
  return persisted ? visible : written
}

// The lookup fields the caller reads, of the record as written, read after the write as a read of it would; a deleted
// record has none.
const lookupValues = async (trx: Db, access: RequestAccess, written: StoredRecord) => {
  const lookups = Object.values(access.model.fields).filter((field) => field.lookup)
  if (lookups.length === 0) return {}
  const found = await fetchRecord(trx, access.entry, keyOf(access, written.record), tenantScope(access.entry, access.session)?.tenantValue, { deleted: 'show', fields: lookups })
  return found?.record ?? {}
}

/**
 * The caller sees the readable fields only, its lookup fields among them, files as objects with their URL; hooks get
 * the whole record, a set encrypted field as `encrypted`.
 */
export const shown = async (trx: Db, access: RequestAccess, written: StoredRecord): Promise<WriteResult> => presented(access, await lookedUp(trx, access, written), trx)

/** The record as written with its lookup fields, still to be `presented`: a batch presents all of one resource's at once. */
export const lookedUp = async (trx: Db, access: RequestAccess, written: StoredRecord): Promise<StoredRecord> => ({ ...written, record: { ...written.record, ...(await lookupValues(trx, access, written)) } })

/** How a write gives back the record it wrote: `shown`, or `lookedUp` to present later. */
export type Present = (trx: Db, access: RequestAccess, written: StoredRecord) => Promise<WriteResult>

/** `shown` for a record whose lookup fields were read with it; its reader fields read through `db`. */
export const presented = async (access: RequestAccess, written: StoredRecord, db: Db): Promise<WriteResult> => (await presentedAll(access, [written], db))[0]!

/** `presented` for many records of one resource, its reader fields worked out once for all of them. */
export const presentedAll = async (access: RequestAccess, written: readonly StoredRecord[], db: Db): Promise<WriteResult[]> => {
  const rows = await presentFiles(access, await withReaderValues(access, written.map((entry) => pickFields(entry.record, Object.keys(access.model.fields))), db))
  return rows.map((record, at) => ({ record, etag: written[at]!.etag }))
}

/**
 * Runs the pipeline hooks for one write, inside the transaction, and adds the files it took out of its row to `removed`,
 * which the write schedules for deletion once it commits.
 */
export const notifier = (deps: Deps, access: RequestAccess, removed: ScheduledDelete[]) => async (trx: Db, kind: WriteEvent['operation'], before?: Row, after?: Row) => {
  const { session } = access
  const event: WriteEvent = {
    operation: kind,
    resource: access.full,
    user: session.user,
    ...(session.tenant !== undefined && { tenant: session.tenant }),
    ...(session.anonymous && { anonymous: true as const }),
    session,
    ...(before && { before: maskEncrypted(access.full, before) }),
    ...(after && { after: maskEncrypted(access.full, after) }),
  }
  for (const hook of deps.hooks) await hook(event, trx)
  removed.push(...removedFiles(access, kind, before, after))
}
