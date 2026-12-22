import { useLayoutEffect, useState } from 'react'
import { createStateStore } from './state-store'
import { useStateStores } from './state-stores'

/** What `@read.<name>.<state>` reads of a named function read (`state-paths.ts`), and the key its answer is kept by, where a query reads it. */
export type ReadState = { loading: boolean; refreshing: boolean; failed: boolean; error?: string; value: unknown; queryKey?: readonly unknown[] }

export type ReadStates = Readonly<Record<string, ReadState>>

const same = (one: ReadState, other: ReadState) => one.loading === other.loading && one.refreshing === other.refreshing && one.failed === other.failed && one.error === other.error && Object.is(one.value, other.value) && one.queryKey === other.queryKey

/**
 * A page's store of its named reads, by name. A name two reads draw under, such as one in a dialog opened over the page
 * and one on the page, reads as the one that began drawing last; once that one goes, the other's reads again.
 */
export const createReadStates = () => {
  const store = createStateStore<ReadStates>({})
  // Each name's reads, in the order they began drawing
  const owners = new Map<string, Map<symbol, ReadState>>()
  const show = (name: string) => {
    const newest = [...(owners.get(name)?.values() ?? [])].at(-1)
    store.update((reads) => {
      const was = Object.hasOwn(reads, name) ? reads[name] : undefined
      if (newest === undefined) {
        if (was === undefined) return reads
        const { [name]: _, ...rest } = reads
        return rest
      }
      return was !== undefined && same(was, newest) ? reads : { ...reads, [name]: newest }
    })
  }
  const publish = (name: string, owner: symbol, state: ReadState) => {
    const held = owners.get(name) ?? new Map<symbol, ReadState>()
    owners.set(name, held.set(owner, state))
    show(name)
  }
  const withdraw = (name: string, owner: symbol) => {
    const held = owners.get(name)
    held?.delete(owner)
    if (held?.size === 0) owners.delete(name)
    show(name)
  }
  return { ...store, publish, withdraw }
}

type OwnReadStates = ReturnType<typeof createReadStates>

/** Tells the page's reads store how the read `name` stands while it draws; it reads as nothing once it no longer draws. */
export const useReportRead = (name: string, { loading, refreshing, failed, error, value, queryKey }: ReadState) => {
  const store = useStateStores().read as OwnReadStates | undefined
  const [owner] = useState(() => Symbol(name))
  useLayoutEffect(() => {
    store?.publish(name, owner, { loading, refreshing, failed, ...(error !== undefined && { error }), value, ...(queryKey && { queryKey }) })
  }, [store, name, owner, loading, refreshing, failed, error, value, queryKey])
  useLayoutEffect(() => () => store?.withdraw(name, owner), [store, name, owner])
}
