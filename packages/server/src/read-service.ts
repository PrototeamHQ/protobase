import type { LiveAsk } from './live/token/live-preference'
import type { ResourceModel } from '@protobase/schema'
import { batchEachQuery, type Db } from '@protobase/query'
import type { Deps } from './deps'
import { presentFiles } from './files/present'
import { storedColumns } from './readers/reader-columns'
import { withReaderValues } from './readers/reader-values'
import { deletedRows, selectedFields } from './params'
import { notFound } from './problem'
import type { Entry } from './registry'
import { fetchFirstReadable, recordAccesses } from './record-access'
import { ownScope, requireOperation, visibleFields, writableFields, type RequestAccess } from './request-access'
import { keyFilter } from './live/token/key-filter'
import { rowPermissions } from './row-permissions'
import { pickFields } from './rows'
import { snapshotReadTransaction } from './transactions'
import type { Session } from './types'

export type RecordPermissions = { update: boolean; delete: boolean; actions?: string[]; fields: Record<string, 'edit' | 'read'> }

/**
 * `edit` for fields the caller may change on this record, `read` for the rest (sensitive ones included); hidden fields
 * are not listed at all, nor is a write-only one unless the caller may change it here.
 */
export const fieldModes = (access: RequestAccess, canUpdate: boolean) => {
  const writable = canUpdate ? writableFields(access, 'update') : []
  const readable = Object.keys(access.readable.fields).map((name) => [name, writable.includes(name) ? 'edit' : 'read'])
  const writeOnly = writable.filter((name) => !Object.hasOwn(access.readable.fields, name)).map((name) => [name, 'edit'])
  return Object.fromEntries([...readable, ...writeOnly]) as RecordPermissions['fields']
}

/**
 * The record with this key as the caller may see it: readable fields only, inside the caller's tenant and row filter,
 * or of no tenant for a role that reads every organization (`recordAccesses`). A key outside the tenant, outside the row filter, or failing a record-level read rule is a plain 404. `showDeleted`
 * also finds a soft-deleted record, and is refused on a resource without a soft delete once the caller may read it.
 * `live` asks for a live token of the read (`token`), for a live resource when the app has one to give and no
 * record-level read rule decides it, which reads no filter and hears at most once per `live.every` milliseconds when it
 * says: the read then runs in one snapshot. `fields`, the
 * selection of `?fields=`, is checked against the caller's readable fields and is what the token names (`columns`).
 */
export const readRecord = async (deps: Deps, entry: Entry, session: Session, key: (string | number)[], showDeleted = false, live: LiveAsk | false = false, fields?: string) => {
  const accesses = await recordAccesses(deps, entry, session)
  const [access] = accesses
  requireOperation(access, 'read')
  const deleted = deletedRows(access.full, showDeleted)
  const asked = live && entry.model.live && deps.liveTokens && !access.resolved.recordChecks.includes('read')
  const subject = asked ? await deps.liveTokens!.subject(session) : undefined
  // The token names the fields asked for, checked before its read; without one, `fields` is checked once the record is found
  const sealed = subject && selectedFields(access.model, fields)

  const readFound = async (trx: Db) => {
    const found = await fetchFirstReadable(trx, accesses, key, deleted, (one) => ({ etagFields: Object.keys(one.model.fields), fields: visibleFields(one) }))
    if (!found) return undefined
    const { access, current } = found
    const names = Object.keys(access.model.fields)
    const record = pickFields(current.record, names)
    const [row] = await rowPermissions(trx, access, [record])
    const shown = (model: ResourceModel) => deleted === 'show' ? { ...model, softDelete: undefined } : model
    const full = shown(access.full)
    const token = subject && (await deps.liveTokens!.seal(trx, subject, {
      model: shown(access.model), scope: ownScope(access, full), filter: keyFilter(full, key),
      fields: sealed ?? names, stored: storedColumns(access.model, sealed), ...(live && live.every && { every: live.every }),
    }))
    return { access, record, etag: current.etag, permissions: { ...row!, fields: fieldModes(access, row!.update) }, token }
  }
  const found = subject ? await snapshotReadTransaction(deps.db, deps.statementTimeoutMs, readFound) : await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, readFound)
  if (!found) throw notFound(`No ${entry.name} with this key`)
  const { access: reader, ...read } = found
  const columns = subject ? sealed : selectedFields(reader.model, fields)
  return { ...read, columns, record: (await presentFiles(reader, await withReaderValues(reader, [read.record], deps.db, columns)))[0]! }
}
