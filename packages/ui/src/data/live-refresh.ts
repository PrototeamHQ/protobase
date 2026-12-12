import type { QueryClient } from '@tanstack/react-query'
import { isLiveList, readsResource } from './query-keys'

/** How long changes gather after a refresh before what shows them is read again, so a burst of writes costs one refetch per query per window. */
export const gatherMs = 300

/**
 * Reads again what the page shows of the resources whose records changed: every query keyed by the resource, and every
 * planned read that reads it, as after a write of the page's own, but a list that follows its own query (`isLiveList`). While a form holds unsaved changes (`paused`), the records stay as they are, only marked
 * stale, so the form's Save still finds a conflict. The first change after a quiet window refreshes at once; changes within the
 * following window gather and refresh together when it ends.
 */
export const liveRefresh = (queryClient: QueryClient, paused: () => boolean) => {
  const pending = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined

  // A query's first fetch is shared with any refetch asked while it runs, so it would show the records from before the change:
  // it is left to finish, then read again once, unless a form has come to hold its record by then.
  const awaited = new WeakSet<Promise<unknown>>()
  const flush = () => {
    const resources = new Set(pending)
    pending.clear()
    const shown = (key: readonly unknown[]) => readsResource(key, resources) && !isLiveList(key)
    const refetchType = (key: readonly unknown[]) => (key[0] === 'record' && paused() ? 'none' : 'active')
    for (const query of queryClient.getQueryCache().findAll({ predicate: (query) => shown(query.queryKey) })) {
      const { promise } = query
      if (query.state.data !== undefined || !promise || awaited.has(promise)) continue
      awaited.add(promise)
      const again = () => void queryClient.invalidateQueries({ queryKey: query.queryKey, exact: true, refetchType: refetchType(query.queryKey) })
      promise.then(again, again)
    }
    void queryClient.invalidateQueries({ predicate: (query) => shown(query.queryKey) && query.queryKey[0] !== 'record' })
    void queryClient.invalidateQueries({ predicate: (query) => shown(query.queryKey) && query.queryKey[0] === 'record', refetchType: paused() ? 'none' : 'active' })
  }

  const windowEnded = () => {
    timer = undefined
    if (pending.size === 0) return
    flush()
    timer = setTimeout(windowEnded, gatherMs)
  }

  return {
    changed: (resources: Iterable<string>) => {
      for (const resource of resources) pending.add(resource)
      if (pending.size === 0 || timer) return
      flush()
      timer = setTimeout(windowEnded, gatherMs)
    },
    stop: () => clearTimeout(timer),
  }
}
