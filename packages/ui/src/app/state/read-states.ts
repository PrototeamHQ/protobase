import { useLayoutEffect } from 'react'
import { createStateStore, type OwnStateStore } from './state-store'
import { useStateStores } from './state-stores'

/** What `@read.<name>.<state>` reads of a named function read (`state-paths.ts`). */
export type ReadState = { loading: boolean; refreshing: boolean; failed: boolean; value: unknown }

export type ReadStates = Readonly<Record<string, ReadState>>

/** A page's store of its named reads, by name. */
export const createReadStates = () => createStateStore<ReadStates>({})

/** Tells the page's reads store how the read `name` stands while it draws; it reads as nothing once it no longer draws. */
export const useReportRead = (name: string, { loading, refreshing, failed, value }: ReadState) => {
  const store = useStateStores().read as OwnStateStore<ReadStates> | undefined
  useLayoutEffect(() => {
    store?.update((reads) => {
      const was = reads[name]
      if (was && was.loading === loading && was.refreshing === refreshing && was.failed === failed && Object.is(was.value, value)) return reads
      return { ...reads, [name]: { loading, refreshing, failed, value } }
    })
  }, [store, name, loading, refreshing, failed, value])
  useLayoutEffect(
    () => () =>
      store?.update(({ [name]: _, ...rest }) => rest),
    [store, name],
  )
}
