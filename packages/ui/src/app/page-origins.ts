import { guarded } from '../lib/guarded'
import type { PageOrigin } from './page-origin'

const storageKey = 'protobase:page-origins'
/** The trails kept, the most recent ones, so the storage stays small however long the tab is used. */
const kept = 50

type Stored = { reader: string; trails: [string, PageOrigin['trail']][] }

const read = (storage: Pick<Storage, 'getItem'>): Stored | undefined =>
  guarded(() => {
    const raw = storage.getItem(storageKey)
    if (raw === null) return undefined
    const parsed = JSON.parse(raw) as Partial<Stored> | null
    return typeof parsed?.reader === 'string' && Array.isArray(parsed.trails) ? (parsed as Stored) : undefined
  }, undefined)

/**
 * The origin of each history entry of a tab, by the entry's id, for one reader at a time, kept in `storage` (the tab's
 * session storage) so they outlast a reload. They hold record titles and filters, so they are never in the browser
 * history itself, which nothing can clear: signing out clears them here, and an old entry's id then finds nothing.
 */
export const createPageOrigins = (storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) => {
  const stored = read(storage)
  let reader = stored?.reader
  // The most recent last
  const trails = new Map(stored?.trails)

  const originOf = (entry: string): PageOrigin | undefined => {
    const trail = trails.get(entry)
    return trail && reader !== undefined ? { reader, trail } : undefined
  }

  const clear = () => {
    reader = undefined
    trails.clear()
    guarded(() => storage.removeItem(storageKey), undefined)
  }

  /** Forgets the trails of anyone but `next`. */
  const keepOnly = (next: string) => {
    if (reader !== undefined && reader !== next) clear()
  }

  const save = (entry: string, origin: PageOrigin | undefined) => {
    if (origin) keepOnly(origin.reader)
    if (!origin && !trails.has(entry)) return
    trails.delete(entry)
    if (origin) {
      reader = origin.reader
      trails.set(entry, origin.trail)
    }
    for (const oldest of [...trails.keys()].slice(0, Math.max(0, trails.size - kept))) trails.delete(oldest)
    guarded(() => storage.setItem(storageKey, JSON.stringify({ reader, trails: [...trails] })), undefined)
  }

  return { originOf, save, keepOnly, clear }
}
