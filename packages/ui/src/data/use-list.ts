import { useInfiniteQuery, type InfiniteData, type QueryKey, type UseInfiniteQueryOptions } from '@tanstack/react-query'
import { filterText, type Client, type FilterInput, type ListPage } from '@protobase/client'
import { useClient } from './api-provider'
import { keys, liveListMark } from './query-keys'

export type UseListParams = {
  filter?: FilterInput
  orderBy?: string
  pageSize?: number
  fields?: string[]
  /** Keeps to the records the reader may do this on, as `client.list`'s `can`. */
  can?: string
  /** Names the records relations point at, as `client.list`'s `labels`: `{ product_id: 'name' }`. */
  labels?: Record<string, string>
  /** Start at this page token instead of the first page, for example one from `useAnchors`. */
  startToken?: string
  enabled?: boolean
  /** Asks for a live token of each page's read (`client.list`'s `live`), which `useLiveList` follows the query with. */
  live?: true | { every: number }
  /** TanStack Query's `refetchInterval`: refetch every so many milliseconds, `false` to stop, or a function of the query. */
  refetchInterval?: UseInfiniteQueryOptions<ListPage<Row>, Error, InfiniteData<ListPage<Row>>, QueryKey, string>['refetchInterval']
}

type Row = Record<string, unknown>

type ListRequest = Pick<UseListParams, 'filter' | 'orderBy' | 'pageSize' | 'fields' | 'can' | 'labels' | 'startToken' | 'live'>

/** Infinite pages of a resource, following `next_page_token`, as `useList` reads them. */
export const listPagesQuery = (client: Client, resource: string, { filter, orderBy, pageSize = 50, fields, can, labels, startToken = '', live }: ListRequest) => {
  const text = filterText(filter) ?? ''
  return {
    queryKey: [...keys.list(resource, text, orderBy ?? '', pageSize, startToken), fields?.join(',') ?? '', ...(can === undefined ? [] : [{ can }]), ...(labels ? [labels] : []), ...(live ? [liveListMark, live === true ? 0 : live.every] : [])],
    initialPageParam: startToken,
    queryFn: ({ pageParam }: { pageParam: string }): Promise<ListPage<Row>> => client.list(resource, { filter: text, orderBy, pageSize, fields, can, labels, pageToken: pageParam, ...(live && { live }) }),
    getNextPageParam: (last: ListPage<Row>) => last.nextPageToken || undefined,
  }
}

/** Infinite pages of a resource, following `next_page_token`. */
export const useList = (resource: string, { enabled = true, refetchInterval, ...request }: UseListParams = {}) => {
  const query = useInfiniteQuery({ ...listPagesQuery(useClient(), resource, request), enabled, refetchInterval })
  const pages = query.data?.pages ?? []
  return {
    ...query,
    items: pages.flatMap((page) => page.items),
    totalEstimate: pages[0]?.totalSizeEstimate,
    /** Per relation asked for in `labels`, the names of the records it points at, from every page loaded. */
    labels: Object.fromEntries(Object.keys(request.labels ?? {}).map((name) => [name, Object.assign({}, ...pages.map((page) => page.labels?.[name] ?? {})) as Record<string, string>])),
  }
}
