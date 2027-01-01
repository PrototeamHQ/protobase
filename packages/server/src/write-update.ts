import type { Db } from '@protobase/query'
import type { CheckedFilter } from '@protobase/schema'
import type { Deps } from './deps'
import { bindingOf } from './encryption/binding'
import { sealValues } from './encryption/seal-values'
import { attachFiles } from './files/attach'
import { checkMailSenders } from './personal-mail/check-mail-senders'
import { checkPicks } from './picks'
import type { ScheduledDelete } from './files/cleanup-schedule'
import { badRequest } from './problem'
import { fetchRecord, updateRecord, type StoredRecord } from './records'
import { targetFilter, type RequestAccess } from './request-access'
import { assertWritten, checkParents, checkPrecondition, decide, denied, firstKeyField, grantMove, missing, notifier, type GrantMove } from './write-shared'
import { tenantScope } from './tenant'
import type { Row } from './types'
import { checkRules, validateFields } from './validate-body'
import { prepareValues } from './prepare-values'

/** An update that was loaded, locked and checked but not yet written; `parents` checks the record as written. */
export type UpdatePlan = { current: StoredRecord; values: Row; filter?: CheckedFilter; move?: GrantMove; parents: (record: Row) => Promise<void> }

/**
 * Everything an update needs before it writes: the row (locked, inside the caller's tenant and row filters), the ETag
 * precondition, validation against the fields the caller may write, the record-level rule with its filter, and the
 * parents (`.parent()`) it leaves and moves to, checked in one call so they are locked in one order.
 */
export const planUpdate = async (trx: Db, access: RequestAccess, key: (string | number)[], body: unknown, ifMatch: string | null, required = true): Promise<UpdatePlan> => {
  const { entry, full } = access
  const tenant = tenantScope(entry, access.session)?.tenantValue
  const target = targetFilter(access, 'update')
  const current = await fetchRecord(trx, entry, key, tenant, { deleted: 'hide', lock: true, ...(target && { filter: target }), etagFields: Object.keys(access.model.fields) })
  if (!current) throw missing(entry)
  checkPrecondition(current, ifMatch, required)
  // The rules see the mail senders as they are stored.
  const checked = checkRules(access, 'update', await checkPicks(access, await checkMailSenders(access, validateFields(access, 'update', body), current.record), current.record, trx), current.record)
  // The rules check what the caller sent, and again what `.prepare()` returns.
  const values = await prepareValues(trx, access, 'update', await attachFiles(access, checked, current.record), current.record)
  const changing = Object.keys(values).length > 0
  const filter = changing ? await decide(access, 'update', current.record, values) : undefined
  if (filter && !(await fetchRecord(trx, entry, key, tenant, { filter, fields: [firstKeyField(access)] }))) throw denied(entry, 'update')
  const parents = checkParents(trx, access, 'update')
  const move = changing && full.recordGrants?.parent ? await grantMove(trx, access, current.record, values) : undefined
  if (changing) await parents(current.record, { ...current.record, ...values })
  return { current, values, ...(filter && { filter }), parents, move }
}

// Encrypted values are bound to their record's key, so a record that has encrypted fields keeps its key.
const refuseKeyChange = (access: RequestAccess, plan: UpdatePlan) => {
  const { full, entry } = access
  if (!Object.values(full.fields).some((field) => field.encrypted)) return
  const changed = full.primaryKey.some((name) => Object.hasOwn(plan.values, name) && String(plan.values[name]) !== String(plan.current.record[name]))
  if (changed) throw badRequest('key-change-unsupported', `The key of a ${entry.name} record cannot change: its encrypted fields are bound to it`)
}

/** Writes a planned update, checks the row as written against the filters, and runs the hooks (see `notifier`). */
export const applyUpdate = async (trx: Db, deps: Deps, access: RequestAccess, key: (string | number)[], plan: UpdatePlan, removed: ScheduledDelete[]) => {
  const { entry, full } = access
  refuseKeyChange(access, plan)
  const tenant = tenantScope(entry, access.session)?.tenantValue
  const values = sealValues(deps.encryption, full, plan.values, (field) => bindingOf(full, field, plan.current.record))
  const written = await updateRecord(trx, entry, key, tenant, values, { etagFields: Object.keys(access.model.fields) })
  const updated = await assertWritten(trx, access, written, 'update', plan.filter, plan.move)
  await plan.parents(updated.record)
  await notifier(deps, access, removed)(trx, 'update', plan.current.record, updated.record)
  return updated
}
