import type { InfiniteData, QueryClient } from '@tanstack/react-query'
import type { ListPage, QueryRowChange } from '@protobase/client'

type Row = Record<string, unknown>

/**
 * A list query's rows applied as they come (`apply`) but while a read of the list runs, such as of an earlier page: then
 * they wait for it, or the pages it read from would replace them, and apply once it ends, unless it read the list anew,
 * whose new token follows on from its own read. `stop` ends the wait.
 */
export const afterReads = (queryClient: QueryClient, queryKey: readonly unknown[], apply: (rows: QueryRowChange[]) => void) => {
  const waiting: QueryRowChange[] = []
  let stop: (() => void) | undefined
  const reading = () => queryClient.getQueryState(queryKey)?.fetchStatus === 'fetching'
  const tokenNow = () => queryClient.getQueryData<InfiniteData<ListPage<Row>>>(queryKey)?.pages[0]?.liveToken
  const onRows = (rows: QueryRowChange[]) => {
    if (!reading() && !stop) return apply(rows)
    waiting.push(...rows)
    if (stop) return
    const token = tokenNow()
    stop = queryClient.getQueryCache().subscribe(() => {
      if (reading()) return
      stop!()
      stop = undefined
      const rows = waiting.splice(0)
      if (tokenNow() === token) apply(rows)
    })
  }
  return { onRows, stop: () => stop?.() }
}
