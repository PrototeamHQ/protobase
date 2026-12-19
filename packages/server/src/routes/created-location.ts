import { encodeKey } from '@protobase/schema/internal'
import type { Deps } from '../deps'
import type { Entry } from '../registry'

/** The `Location` of a record just created: its address in the API, by its key. */
export const createdLocation = (deps: Deps, entry: Entry, record: Record<string, unknown>) => {
  const key = entry.model.primaryKey.map((name) => record[name] as string | number)
  // encodeKey already percent-encodes the parts of a composite key
  return `${deps.basePath}/${entry.name}/${key.length === 1 ? encodeURIComponent(String(key[0])) : encodeKey(key)}`
}
