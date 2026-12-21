import { useQueries } from '@tanstack/react-query'
import { useMemo } from 'react'
import { cardPageSize, type PageBatch } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { useClient } from '../data/api-provider'
import { batchesPart } from '../data/query-keys'
import { batchesKey, loadPageBatches, pendingBatches, type Batched } from './page-batches'

type Row = Record<string, unknown>

type Request<R> = {
  resources: Record<string, ResourceModel>
  views: Record<string, ViewModel>
  model: ResourceModel
  batches: PageBatch[]
  rows: readonly R[] | undefined
  /** How many rows a page holds, each page's batches read once for it: a card page's size unless the rows came in others. */
  pageSize?: number
}

/**
 * What `batches` hold for each of `rows`, read together by a block of their own, such as an embedded list or a list's
 * later pages: each batch read once per page of them, a page read before kept as it is. A row's entry is `undefined`
 * while its page reads, and each of its blocks failed when its page's read did; all of it without batches or rows.
 */
export const useBatchesOf = <R extends Row>({ resources, views, model, batches, rows, pageSize = cardPageSize }: Request<R>): Array<Batched | undefined> | undefined => {
  const client = useClient()
  const pages = rows === undefined || batches.length === 0 ? [] : Array.from({ length: Math.ceil(rows.length / pageSize) }, (_, index) => rows.slice(index * pageSize, (index + 1) * pageSize))
  const signature = batchesPart(batches)
  const queries = useQueries({
    queries: pages.map((page) => ({
      // The rows' values the batches read by, not their keys alone, so a row whose source changes reads again
      queryKey: ['batches', model.name, signature, page.map((row) => [...model.primaryKey, ...new Set(batches.map((batch) => batch.source))].map((name) => JSON.stringify(row[name] ?? null)).join(','))],
      queryFn: () => loadPageBatches({ client, resources, views, batches, records: [...page] }),
    })),
  })
  if (pages.length === 0) return
  return queries.flatMap((query, index) => {
    if (query.data) return query.data
    // A page whose read failed fails each block of it, as a failed batch does, so a list says so rather than waiting
    if (query.error) return pages[index]!.map(() => Object.fromEntries(batches.map((batch) => [batch.block, { error: query.error }])))
    return pages[index]!.map(() => undefined)
  })
}

/** `rows` with what `batches` hold for each under `batchesKey`, once its page read it; `pendingBatches` there meanwhile. */
export const useRowBatches = <R extends Row>(request: Request<R>): R[] | undefined => {
  const batched = useBatchesOf(request)
  const { rows } = request
  return useMemo(() => rows?.map((row, index) => (batched === undefined ? row : { ...row, [batchesKey]: batched[index] ?? pendingBatches })), [rows, batched])
}
