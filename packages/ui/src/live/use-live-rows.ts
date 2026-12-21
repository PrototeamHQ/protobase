import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { useClient } from '../data/api-provider'
import { batchesPart, keys } from '../data/query-keys'
import type { RowSource } from '../data-grid'
import { createGridLoader, type GridLoaderOptions } from './grid-loader'
import type { RelatedColumnLoad } from './related-column-rows'
import type { PageBatch } from '@protobase/layout'

export type LiveRowsParams = {
  resources: Record<string, ResourceModel>
  views: Record<string, ViewModel>
  model: ResourceModel
  columns: string[]
  filter: string
  orderBy: string
  /** Related columns loaded with each page of rows. */
  related?: RelatedColumnLoad[]
  /** What the cards drawn from the rows read beside them, once per page. */
  batches?: PageBatch[]
}

/** The first page `useLiveRows` reads, as a query a page can start ahead of it; each fetch makes every page of the list stale first. */
export const liveFirstPageQuery = (options: GridLoaderOptions) => {
  const { queryClient, model, columns, filter, orderBy } = options
  return {
    // What the cards read beside the rows is in the key, so a page read without it is not taken for one with it
    queryKey: [...keys.first(model.name, filter, orderBy), columns.join(','), ...(options.batches ? [batchesPart(options.batches)] : [])],
    queryFn: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.pages(model.name, filter, orderBy), refetchType: 'none' })
      return createGridLoader(options).page(0)
    },
  }
}

/**
 * A grid row source backed by the API; `total` is the server's estimate from the first page. `page` loads one page of
 * the same rows by number, and `key` names them in the query cache, for list displays that page through them. Each
 * fetch of the first page, as on a return to the window, makes every page of the list stale and gives the source a new
 * `revision`, so the rows on screen are loaded again.
 */
export const useLiveRows = ({ resources, views, model, columns, filter, orderBy, related, batches }: LiveRowsParams) => {
  const client = useClient()
  const queryClient = useQueryClient()
  const columnKey = columns.join(',')
  const relatedKey = JSON.stringify(related ?? [])
  const batchesKey = JSON.stringify(batches ?? [])
  const options = useMemo<GridLoaderOptions>(
    () => ({ queryClient, client, resources, views, model, columns, filter, orderBy, ...(related && { related }), ...(batches && batches.length > 0 && { batches }) }),
    [queryClient, client, resources, views, model, columnKey, filter, orderBy, relatedKey, batchesKey],
  )
  const loader = useMemo(() => createGridLoader(options), [options])
  const firstPage = liveFirstPageQuery(options)
  const first = useQuery(firstPage)
  const source = useMemo<RowSource | undefined>(
    () => (first.data ? { total: first.data.total, loadRows: loader.loadRows, cachedRows: loader.cachedRows, revision: first.dataUpdatedAt } : undefined),
    [first.data, first.dataUpdatedAt, loader],
  )
  return { source, error: first.error, isLoading: first.isLoading, page: loader.page, key: firstPage.queryKey }
}
