import type { Crumb } from '../app-shell'
import { guarded } from '../lib/guarded'
import type { PageOrigin } from './page-origin'

const storageKey = 'protobase:page-origins'
/** The trails kept, the most recent ones, so the storage stays small however long the tab is used. */
const kept = 50

type Stored = { reader: string; trails: [string, Crumb[]][] }

// A link a browser keeps on the app's own origin: it reads `//host` and `/\host` as another one
const appOrigin = 'http://app.invalid'
const isPath = (value: unknown) => {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return false
  try {
    return new URL(value, appOrigin).origin === appOrigin
  } catch (error) {
    if (error instanceof TypeError) return false
    throw error
  }
}

const isCrumb = (value: unknown): value is Crumb => {
  if (typeof value === 'string') return true
  if (typeof value !== 'object' || value === null) return false
  const { label, href } = value as { label?: unknown; href?: unknown }
  return typeof label === 'string' && (href === undefined || isPath(href))
}

const isTrail = (value: unknown): value is [string, Crumb[]] => Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && Array.isArray(value[1]) && value[1].every(isCrumb)

const parsed = (raw: string): unknown => {
  try {
    return JSON.parse(raw)
  } catch (error) {
    if (error instanceof SyntaxError) return
    throw error
  }
}

/** What the storage holds; nothing when any of it is not what `createPageOrigins` writes. */
const read = (storage: Pick<Storage, 'getItem'>): Stored | undefined => {
  const raw = guarded(() => storage.getItem(storageKey), null)
  const value = raw === null ? undefined : parsed(raw)
  if (typeof value !== 'object' || value === null) return
  const { reader, trails } = value as { reader?: unknown; trails?: unknown }
  return typeof reader === 'string' && Array.isArray(trails) && trails.every(isTrail) ? { reader, trails } : undefined
}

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

  const write = () => guarded(() => storage.setItem(storageKey, JSON.stringify({ reader, trails: [...trails] })), undefined)

  const originOf = (entry: string): PageOrigin | undefined => {
    const trail = trails.get(entry)
    return trail && reader !== undefined ? { reader, trail } : undefined
  }

  const clear = () => {
    reader = undefined
    trails.clear()
    guarded(() => storage.removeItem(storageKey), undefined)
  }

  /** Forgets the trails of anyone but `next`, the tab's reader from now on; whether that changed the reader. */
  const keepOnly = (next: string) => {
    if (next === reader) return false
    clear()
    reader = next
    return true
  }

  const save = (entry: string, origin: PageOrigin | undefined) => {
    if (origin) keepOnly(origin.reader)
    if (!origin && !trails.has(entry)) return
    trails.delete(entry)
    if (origin) trails.set(entry, origin.trail)
    for (const oldest of [...trails.keys()].slice(0, Math.max(0, trails.size - kept))) trails.delete(oldest)
    write()
  }

  return { originOf, save, keepOnly, clear }
}
