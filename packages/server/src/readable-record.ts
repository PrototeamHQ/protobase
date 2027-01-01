import type { Db } from '@protobase/query'
import type { FieldModel, RecordAddress } from '@protobase/schema'
import type { Deps } from './deps'
import { fetchReadable } from './fetch-readable'
import { canonicalKey } from './key'
import { requestAccess, type RequestAccess } from './request-access'
import type { Session } from './types'

/** The record at an address as the caller may read it, with its resource's entry, its key and the `more` fields asked for; `undefined` when they may not, there is none, or the key is none of that resource's. */
export const readableRecord = async (db: Db, deps: Deps, session: Session, { resource, key }: RecordAddress, more: (access: RequestAccess) => FieldModel[] = () => []) => {
  const entry = deps.registry.find(resource)
  const at = entry && canonicalKey(entry, key)
  if (!at) return undefined
  const access = await requestAccess(deps, entry, session)
  if (!access.resolved.operations.read) return undefined
  const found = await fetchReadable(db, access, at, 'hide', { fields: [...access.full.primaryKey.map((name) => access.full.fields[name]!), ...more(access)] })
  return found && { access, record: found.record }
}
