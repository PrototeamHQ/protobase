import { batchCount, batchFilter, batchRows, batchValues, cardPageSize, maxPerPage, type PageBatch } from '@protobase/layout'
import type { Client, RelatedLabels } from '@protobase/client'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { listLabels } from './relation-labels'
import { searchAll } from './search-all'

// A page of records reads what the tree drawn per record reads beside them once for the whole page (see `pageBatches`),
// as its related columns are: one read per list or count, each record taking its own rows or count from it.

/** Where a row of a page keeps what its page's batched reads hold for it, by the block that draws it. */
export const batchesKey = '$batches'

/** What one block's batched read holds for one record: its rows and their relations' names, its count, or why it failed. */
export type BatchedRead = { rows: Record<string, unknown>[]; labels?: RelatedLabels } | { total: number } | { error: unknown }

/** A row's batched reads while its page reads them, as `batchesKey` holds it, so a card tells it from none. */
export const pendingBatches = 'pending'

/** What a page's batched reads hold for one record, by the block's place in the tree. */
export type Batched = Record<string, BatchedRead>

type Row = Record<string, unknown>

type Read = { batch: PageBatch; rows?: Row[]; labels?: RelatedLabels; groups?: Array<{ value: unknown; count: number }>; error?: unknown }

// One read for the whole page: a list keeping the first rows per value, all keys an array list names, or a count per value
const readBatch = async (client: Client, resources: Record<string, ResourceModel>, views: Record<string, ViewModel>, batch: PageBatch, records: Row[]): Promise<Read> => {
  const values = batchValues(batch, records)
  const filter = batchFilter(batch, values)
  if (filter === undefined) return { batch, rows: [], groups: [] }
  // A count per value, as many values to a read as the largest page holds groups
  if (batch.kind === 'count') {
    const chunks = Array.from({ length: Math.ceil(values.length / maxPerPage) }, (_, index) => values.slice(index * maxPerPage, (index + 1) * maxPerPage))
    const answers = await Promise.all(chunks.map((chunk) => client.aggregate(batch.resource, { groupBy: batch.by, filter: batchFilter(batch, chunk), limit: chunk.length })))
    return { batch, groups: answers.flatMap((answer) => answer.groups) }
  }
  const model = resources[batch.resource]
  const labels = model ? listLabels(resources, views, model, batch.fields) : {}
  if (batch.kind === 'array') {
    const all = await searchAll(client, batch.resource, { filter, orderBy: batch.orderBy, fields: batch.fields, labels })
    return { batch, rows: all.items, labels: all.labels }
  }
  // The first rows per value, as many values to a read as the largest page holds all their rows: a page of cards in one
  const perRead = Math.max(1, Math.floor(maxPerPage / batch.perPage))
  const chunks = Array.from({ length: Math.ceil(values.length / perRead) }, (_, index) => values.slice(index * perRead, (index + 1) * perRead))
  const pages = await Promise.all(
    chunks.map((chunk) =>
      client.list(batch.resource, { filter: batchFilter(batch, chunk), orderBy: batch.orderBy, pageSize: chunk.length * batch.perPage, limitPer: { field: batch.by, count: batch.perPage }, fields: batch.fields, labels, etag: false }),
    ),
  )
  const merged: RelatedLabels = {}
  for (const page of pages) for (const [relation, names] of Object.entries(page.labels ?? {})) merged[relation] = { ...merged[relation], ...names }
  return { batch, rows: pages.flatMap((page) => page.items as Row[]), labels: merged }
}

/**
 * What `batches` hold for each of `records`, one page's rows: every batch read once for the whole page, all at once,
 * each record given its own rows or count of each.
 */
export const loadPageBatches = async ({ client, resources, views, batches, records }: { client: Client; resources: Record<string, ResourceModel>; views: Record<string, ViewModel>; batches: PageBatch[]; records: Row[] }): Promise<Batched[]> => {
  if (batches.length === 0) return records.map(() => ({}))
  // A batch that fails fails its own blocks alone: the page's records, and its other batches, still show
  const reads = await Promise.all(batches.map((batch) => readBatch(client, resources, views, batch, records).then((read): Read => read, (error: unknown): Read => ({ batch, error }))))
  return records.map((record) =>
    Object.fromEntries(
      reads.map(({ batch, rows = [], labels, groups = [], error }): [string, BatchedRead] => [
        batch.block,
        error !== undefined ? { error } : batch.kind === 'count' ? { total: batchCount(batch, record, groups) } : { rows: batchRows(batch, record, rows), ...(labels && { labels }) },
      ]),
    ),
  )
}

/**
 * What `batches` hold for each of `records`, which come together in one answer, such as the records in a map's area:
 * read as `loadPageBatches` reads a page, for each run of a page's size of them.
 */
export const loadBatchesByPage = async (options: Parameters<typeof loadPageBatches>[0]): Promise<Batched[]> => {
  const { records } = options
  const pages = Array.from({ length: Math.ceil(records.length / cardPageSize) }, (_, page) => records.slice(page * cardPageSize, (page + 1) * cardPageSize))
  return (await Promise.all(pages.map((page) => loadPageBatches({ ...options, records: page })))).flat()
}
