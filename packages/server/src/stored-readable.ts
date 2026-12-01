import { batchEachQuery } from '@protobase/query'
import type { Deps } from './deps'
import { fetchRecord, type StoredRecord } from './records'
import { recordDecision, type RequestAccess } from './request-access'
import { tenantScope } from './tenant'
import { firstKeyField } from './write-shared'

/**
 * Whether the caller may read a record read for a write, as `fetchReadable` would tell, for an update that changes
 * nothing and so answers the record: `readable` says whether the read found it under the parents the caller reads, a
 * record-level read rule decides on the row as read, and a filter that rule gives is checked by one more read.
 */
export const storedReadable = async (deps: Deps, access: RequestAccess, key: (string | number)[], stored: { read: StoredRecord; readable: boolean }) => {
  if (!stored.readable) return false
  if (!access.resolved.recordChecks.includes('read')) return true
  const decision = await recordDecision(access, 'read', stored.read.record)
  if (typeof decision === 'boolean') return decision
  const tenant = tenantScope(access.entry, access.session)?.tenantValue
  const found = await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, (each) =>
    fetchRecord(each, access.entry, key, tenant, { deleted: 'hide', filter: decision, fields: [firstKeyField(access)] }))
  return found !== undefined
}
