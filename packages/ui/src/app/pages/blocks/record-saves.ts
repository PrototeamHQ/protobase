import { useQueryClient, type QueryClient } from '@tanstack/react-query'

/**
 * One record's saves from the blocks that edit it in place: one after another, the next waiting for the one before
 * it, and the ETag the last one gave with the version it saved over. Every `EditField` of the record shares them, so
 * two fields of one record never race.
 */
export type RecordSaves = { chain: Promise<void>; saved?: { over: string | undefined; etag: string } }

// By app, its query client, so two apps on a page keep their own
const stores = new WeakMap<QueryClient, Map<string, RecordSaves>>()

/** The saves of the record `key` of `resource`, for the app the block sits in. */
export const useRecordSaves = () => {
  const queryClient = useQueryClient()
  return (resource: string, key: string) => {
    const store = stores.get(queryClient) ?? new Map<string, RecordSaves>()
    stores.set(queryClient, store)
    const of = `${resource}:${key}`
    const known = store.get(of)
    if (known) return known
    const made: RecordSaves = { chain: Promise.resolve() }
    store.set(of, made)
    return made
  }
}

/**
 * The ETag a save of the record sends: the one its last save gave, while the page still shows the version that save
 * went over or the one it gave, so a save queued behind another goes on from it; the page's own once the page read a
 * newer version, such as someone else's change.
 */
export const etagToSend = (saves: RecordSaves, shown: string | undefined) => {
  const saved = saves.saved
  return saved && (shown === saved.over || shown === saved.etag) ? saved.etag : (shown ?? '*')
}

/** Runs `save` after the record's saves before it; a save that fails leaves the next ones to run. */
export const queueSave = <T>(saves: RecordSaves, save: () => Promise<T>) => {
  const next = saves.chain.then(save)
  saves.chain = next.then(
    () => undefined,
    () => undefined,
  )
  return next
}
