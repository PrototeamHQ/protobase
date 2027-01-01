import { shownWhereOf, type Db } from '@protobase/query'
import { fetchRecord, type FetchOptions, type Shape } from './records'
import { recordDecision, targetFilter, type RequestAccess } from './request-access'
import type { DeletedRows } from './sql-parts'
import { recordTenant } from './tenant'

/**
 * The row with this key if the caller may read it: inside their tenant (`recordTenant`), row filter and the parents they read, and
 * passing a record-level read rule. Such a rule may look at fields the caller cannot see, so then the whole row is read;
 * the caller cuts it down, or it is read once more as they see it when a field of theirs is shown on some rows only.
 * `lock` locks the row the first read finds.
 */
export const fetchReadable = async (trx: Db, access: RequestAccess, key: (string | number)[], deleted: DeletedRows, { fields, lock, ...shape }: Shape & Pick<FetchOptions, 'lock'>) => {
  const { entry } = access
  const tenant = recordTenant(entry, access.session)
  const recordRule = access.resolved.recordChecks.includes('read')
  const filter = targetFilter(access, 'read')
  // A record-level rule reads the whole row, and the lookup fields asked for beside it
  const read = recordRule && fields ? [...Object.values(entry.model.fields), ...fields.filter((field) => field.lookup)] : fields
  const narrowed = { deleted, ...(filter && { filter }), parents: access.parents }
  const current = await fetchRecord(trx, entry, key, tenant, { ...narrowed, ...(lock && { lock }), ...shape, ...(read && { fields: read }) })
  if (!current || !recordRule) return current
  const decision = await recordDecision(access, 'read', current.record)
  if (decision === false) return undefined
  if (decision !== true && !(await fetchRecord(trx, entry, key, tenant, { deleted, filter: decision, fields: [access.full.fields[access.full.primaryKey[0]!]!] }))) return undefined
  return fields?.some(shownWhereOf) ? fetchRecord(trx, entry, key, tenant, { ...narrowed, ...shape, fields }) : current
}
