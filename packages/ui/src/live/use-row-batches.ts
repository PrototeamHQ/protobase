import { useQueries } from '@tanstack/react-query'
import { useMemo } from 'react'
import { cardPageSize, type PageBatch } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { useClient } from '../data/api-provider'
import { batchesKey, loadPageBatches, type Batched } from './page-batches'
import { batchesQueryKey } from '../data/query-keys'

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
 * while its page reads; all of it without batches or rows.
 */
export const useBatchesOf = <R extends Row>({ resources, views, model, batches, rows, pageSize = cardPageSize }: Request<R>): Array<Batched | undefined> | undefined => {
  const client = useClient()
  const pages = rows === undefined || batches.length === 0 ? [] : Array.from({ length: Math.ceil(rows.length / pageSize) }, (_, index) => rows.slice(index * pageSize, (index + 1) * pageSize))
  const signature = JSON.stringify(batches)
  const read = batches.map((batch) => batch.resource)
  const queries = useQueries({
    queries: pages.map((page) => ({
      queryKey: batchesQueryKey(model.name, read, signature, page.map((row) => model.primaryKey.map((name) => String(row[name])).join(','))),
      queryFn: () => loadPageBatches({ client, resources, views, batches, records: [...page] }),
    })),
  })
  if (pages.length === 0) return
  return queries.flatMap((query, index) => query.data ?? pages[index]!.map(() => undefined))
}

/** `rows` with what `batches` hold for each under `batchesKey`, once its page read it; the rows as they are meanwhile. */
export const useRowBatches = <R extends Row>(request: Request<R>): R[] | undefined => {
  const batched = useBatchesOf(request)
  const { rows } = request
  return useMemo(() => rows?.map((row, index) => (batched?.[index] ? { ...row, [batchesKey]: batched[index] } : row)), [rows, batched])
}
