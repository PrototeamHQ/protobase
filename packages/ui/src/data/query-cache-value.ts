import { notifyManager, useQueryClient, type QueryCache } from '@tanstack/react-query'
import { useMemo, useSyncExternalStore } from 'react'

/**
 * Hears every change of the query cache as TanStack's own hooks do: after the render that made it, never during one. A
 * component that starts a query as it renders adds it to the cache right then, and the cache tells its listeners at
 * once; a store that drew again on that would update another component while React renders this one.
 */
export const subscribeAfterRender = (cache: QueryCache) => (changed: () => void) => cache.subscribe(notifyManager.batchCalls(changed))

/** What `read` gives of the query cache, read again as the cache changes (see `subscribeAfterRender`). */
export const useQueryCacheValue = <T>(read: (cache: QueryCache) => T): T => {
  const cache = useQueryClient().getQueryCache()
  const subscribe = useMemo(() => subscribeAfterRender(cache), [cache])
  const snapshot = () => read(cache)
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}
