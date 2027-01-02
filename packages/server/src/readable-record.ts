import type { Db } from '@protobase/query'
import type { FieldModel, RecordAddress } from '@protobase/schema'
import { recordAddressText } from '@protobase/schema/internal'
import { readableKeys } from './channels/records-readable'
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

/** Which of these records the caller may read, as `readableRecord` decides it for one, by `<resource>/<key>`: one read per resource and access. */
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
    const found = await readableKeys(deps, db, session, entry, keys.map(({ key }) => key), () => recordAccesses(deps, entry, session))
    for (const { address, key } of keys) if (found.has(JSON.stringify(key.map(String)))) readable.add(recordAddressText(address))
  }
  return readable
}
