import type { Db } from '@protobase/query'
import type { FieldModel, RecordAddress } from '@protobase/schema'
import type { Deps } from './deps'
import { canonicalKey } from './key'
import { fetchFirstReadable, recordAccesses } from './record-access'
import type { RequestAccess } from './request-access'
import type { Session } from './types'

/** The record at an address as the caller may read it, with its resource's entry, its key and the `more` fields asked for; `undefined` when they may not, there is none, or the key is none of that resource's. */
export const readableRecord = async (db: Db, deps: Deps, session: Session, { resource, key }: RecordAddress, more: (access: RequestAccess) => FieldModel[] = () => []) => {
  const entry = deps.registry.find(resource)
  const at = entry && canonicalKey(entry, key)
  if (!at) return undefined
  // As reading it through the API does, so one of no organization too, for who reads those beside their own
  const accesses = (await recordAccesses(deps, entry, session)).filter((access) => access.resolved.operations.read)
  const found = await fetchFirstReadable(db, accesses, at, 'hide', (access) => ({ fields: [...access.full.primaryKey.map((name) => access.full.fields[name]!), ...more(access)] }))
  return found && { access: found.access, record: found.current.record }
}
