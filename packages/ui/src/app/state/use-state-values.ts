import { isStatePath } from '@protobase/layout'
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react'
import type { StateStore } from './state-store'
import { useStateStores, type StateVariable } from './state-stores'

type Owned = { path: string; store: StateStore; names: readonly string[] }

const empty: unknown[] = []

/**
 * The values of the state paths among `paths`, such as `@form.valid` and `@action.merge.running`, read through the
 * stores around it: one subscription for all of them, to each store that holds one, and a new render only when one
 * of the values it picked is another, by `Object.is`, as nanostores' `useStore` with `keys` draws again. Changes
 * made in one event draw once, as React batches them. Other paths read nothing here.
 */
export const useStateValues = (paths: readonly string[]): ((path: string) => unknown) => {
  const stores = useStateStores()
  // The paths by their text, so a new list of the same paths subscribes nothing new
  const key = [...new Set(paths.filter(isStatePath))].sort().join('\n')
  const owned = useMemo<Owned[]>(
    () =>
      key === ''
        ? []
        : key.split('\n').flatMap((path) => {
            const [head, ...names] = path.split('.')
            const store = stores[head!.slice(1) as StateVariable]
            return store ? [{ path, store, names }] : []
          }),
    [key, stores],
  )
  const subscribe = useCallback(
    (listener: () => void) => {
      const offs = [...new Set(owned.map((entry) => entry.store))].map((store) => store.subscribe(listener))
      return () => offs.forEach((off) => off())
    },
    [owned],
  )
  // The last values it picked, given back while each is the same, so React keeps the render it has
  const last = useRef<unknown[]>(empty)
  const snapshot = useCallback(() => {
    const next = owned.map((entry) => entry.store.get(entry.names))
    const previous = last.current
    if (previous.length === next.length && next.every((value, index) => Object.is(value, previous[index]))) return previous
    last.current = next
    return next
  }, [owned])
  const values = useSyncExternalStore(subscribe, snapshot, snapshot)
  return useMemo(() => {
    const byPath = new Map(owned.map((entry, index) => [entry.path, values[index]]))
    return (path: string) => byPath.get(path)
  }, [owned, values])
}
