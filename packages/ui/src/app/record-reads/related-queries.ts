import type { RelatedModel } from '@protobase/schema'
import { listColumnNames } from '../../live/columns-from-model'
import { embeddedFields } from '../embedded-list/embedded-fields'
import { embeddedRowsQuery } from '../embedded-list/use-embedded-rows'
import { defaultOrderBy } from '../list-order'
import { blockQuery, type BlockQuery, type PlanReader } from '../pages/block-query'
import { countQuery, listPageQuery } from '../pages/use-layout-data'
import { relatedMatch } from '../related-match'
import { relatedOpens } from '../related-opens'

/** What a record page's reads are made with: the API, the query cache, the app's models and the screen. */
export type RecordReader = Pick<PlanReader, 'client' | 'queryClient' | 'resources' | 'views' | 'fieldTypes' | 'xs'>

/** The count of a related section's records, as `useRelatedCount` reads it; none when it can match nothing. */
export const relatedCountQueries = (reader: RecordReader, item: RelatedModel, recordKey: string): BlockQuery[] => {
  const model = reader.resources[item.resource]
  const match = model && relatedMatch(item, recordKey, reader.resources)
  return model && match !== null && match !== undefined ? [blockQuery(countQuery(reader.client, model, match))] : []
}

/**
 * The queries a related section tied to the record's key makes as it draws, the same keys and requests: its first
 * records as its table or display, its cards or its one record read them, and its count where it shows or hides by it.
 */
export const relatedQueries = (reader: RecordReader, item: RelatedModel, recordKey: string): BlockQuery[] => {
  const { client, resources, views } = reader
  const model = resources[item.resource]
  const match = model && relatedMatch(item, recordKey, resources)
  if (!model || match === null || match === undefined) return []
  const view = views[model.name]
  const orderBy = item.sort || defaultOrderBy(model, view)
  const counted = item.hideEmpty || item.count ? relatedCountQueries(reader, item, recordKey) : []
  if (item.presentation === 'cards' || item.presentation === 'compact') {
    return [blockQuery(listPageQuery(client, model, { filter: match, sort: orderBy, pageSize: item.limit ?? 10 })), blockQuery(countQuery(client, model, match)), ...counted]
  }
  if (item.presentation === 'record') return [blockQuery(listPageQuery(client, model, { filter: match, sort: orderBy, pageSize: 2 })), ...counted]
  // The relation names this record on every row, so it is left out of the default columns
  const columns = item.columns ?? listColumnNames(model, view).filter((name) => name !== item.field)
  const opens = relatedOpens(item, model, resources)
  const { fields, read } = embeddedFields({ model, view, resources, views, fieldTypes: reader.fieldTypes, columns, ...(item.button && { button: item.button }), ...(opens !== undefined && { opens }), bulk: false, xs: reader.xs })
  return [blockQuery(embeddedRowsQuery(reader, { model, filter: match, orderBy, limit: item.limit ?? 10, fields, read })), ...counted]
}
