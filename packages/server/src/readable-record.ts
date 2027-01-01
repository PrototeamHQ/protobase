import type { Db } from '@protobase/query'
import { recordText, type FieldModel, type RecordAddress } from '@protobase/schema'
import { readableKeys } from './channels/records-readable'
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

/** Which of these records the caller may read, as `readableRecord` decides it for one, by `<resource>/<key>`: one read per resource. */
export const readableRecords = async (db: Db, deps: Deps, session: Session, addresses: readonly RecordAddress[]): Promise<Set<string>> => {
  const readable = new Set<string>()
  for (const resource of new Set(addresses.map((each) => each.resource))) {
    const entry = deps.registry.find(resource)
    if (!entry) continue
    const keys = addresses.filter((each) => each.resource === resource).flatMap((address) => {
      const key = canonicalKey(entry, address.key)
      return key ? [{ address, key }] : []
    })
    // By `recordKey`
    const found = await readableKeys(deps, db, session, entry, keys.map(({ key }) => key))
    for (const { address, key } of keys) if (found.has(JSON.stringify(key.map(String)))) readable.add(recordText(address))
  }
  return readable
}
