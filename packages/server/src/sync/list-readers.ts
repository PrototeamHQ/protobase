import { appPath } from '@protobase/schema'
import { sourceOfVia } from './sync-via'

/** What the admins' lists of the syncs need of the app. */
export type SyncLists = {
  /** The synced systems as people read them, by their name in the config. */
  labels: Readonly<Record<string, string>>
  /** Where the app is served; without it links are paths. */
  origin?: string
  /** The names of these user ids, where the app's sign-in knows them. */
  names?: (ids: readonly string[]) => Promise<Record<string, string>>
}

/** Who each id is: their name, the system's for a sync, else the id; none where nobody is known. */
export const whoAre = async (ids: readonly unknown[], { labels, names }: SyncLists) => {
  const people = [...new Set(ids.filter((id) => typeof id === 'string').filter((id) => sourceOfVia(id) === undefined))]
  const known = people.length > 0 ? ((await names?.(people)) ?? {}) : {}
  return ids.map((id) => {
    if (typeof id !== 'string') return undefined
    const source = sourceOfVia(id)
    return source === undefined ? (known[id] ?? id) : (labels[source] ?? source)
  })
}

type About = { resource?: unknown; record_key?: unknown; transaction?: unknown }

/** Where each entry's record opens, at the change it is about when it names one; none for an entry about no record. */
export const recordUrls = (entries: readonly About[], { origin = '' }: SyncLists) =>
  entries.map(({ resource, record_key: key, transaction }) =>
    typeof key === 'string' ? `${origin}${appPath({ kind: 'record', resource: String(resource), key, ...(transaction !== null && transaction !== undefined && { change: String(transaction) }) })}` : undefined)
