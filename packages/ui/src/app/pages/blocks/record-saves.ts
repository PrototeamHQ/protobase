import { useQueryClient, type QueryClient } from '@tanstack/react-query'

/**
 * One record's saves from the blocks that edit it in place: one after another, the next waiting for the one before
 * it, and the ETag the last one gave with every version they went over since the page's own. Every `EditField` of the record shares them, so
 * two fields of one record never race.
 */
export type RecordSaves = { chain: Promise<void>; saved?: { over: ReadonlySet<string | undefined>; etag: string } }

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
 * The ETag a save of the record sends: the one its last save gave, while the page still shows a version the saves in a
 * row went over or the one the last gave, so a save goes on from the one before it however late the page reads the
 * record again; the page's own once the page read another version, such as someone else's change.
 */
export const etagToSend = (saves: RecordSaves, shown: string | undefined) => {
  const saved = saves.saved
  return saved && (saved.over.has(shown) || shown === saved.etag) ? saved.etag : (shown ?? '*')
}

/** Keeps the ETag `given` to a save that sent `sent` while the page showed `shown`, with the versions the saves before it went over when it went on from them. */
export const keepSaved = (saves: RecordSaves, { shown, sent, given }: { shown: string | undefined; sent: string; given: string | undefined }) => {
  const before = saves.saved?.etag === sent ? saves.saved.over : []
  saves.saved = given === undefined ? undefined : { over: new Set([...before, shown, sent]), etag: given }
}

/** Runs `save` after the record's saves before it; a save that fails leaves the next ones to run, and its error is the caller's, or the page's when nobody takes it. */
export const queueSave = <T>(saves: RecordSaves, save: () => Promise<T>) => {
  const next = saves.chain.then(save)
  saves.chain = next.then(
    () => undefined,
    () => undefined,
  )
  // A promise of its own, as `next` counts as handled by the chain
  return next.then((saved) => saved)
}
