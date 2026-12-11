import type { InfiniteData } from '@tanstack/react-query'
import type { ListPage, QueryRowChange } from '@protobase/client'
import type { FieldModel, ResourceModel } from '@protobase/schema'

type Row = Record<string, unknown>

// A timestamp as Postgres writes it in text, such as `2026-12-11 14:48:30.26+00`, as the API answers it: ISO 8601.
const isoTime = (text: string) => new Date(text.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')).toISOString()

/**
 * A column's text from the change stream as the API answers the field: an integer as a number, a bigint as text, a
 * boolean, a JSON value parsed, a timestamp in ISO 8601, anything else as its text; undefined for a field whose value
 * the stream cannot give as the API does, such as a file, whose URL is made per request, or a decimal.
 */
export const apiValue = (field: FieldModel, text: unknown): { value: unknown } | undefined => {
  if (text === null || text === undefined) return { value: null }
  if (typeof text !== 'string') return
  if (field.type === 'integer') return { value: Number(text) }
  if (field.type === 'boolean') return { value: text === 't' }
  if (field.type === 'json') return { value: JSON.parse(text) as unknown }
  if (field.type === 'timestamp') return { value: isoTime(text) }
  if (field.type === 'relation') return field.relation?.columns.length === 1 ? { value: /^-?\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : text } : undefined
  if (field.type === 'file' || field.type === 'decimal' || field.lookup) return
  return { value: text }
}

/** A changed row's values by field, of `fields`; undefined when one of them cannot come from the stream. */
export const rowOf = (model: ResourceModel, fields: readonly string[], values: Record<string, unknown>): Row | undefined => {
  const row: Row = {}
  for (const name of fields) {
    const field = model.fields[name]
    if (!field || !(field.column in values)) return
    const converted = apiValue(field, values[field.column])
    if (!converted) return
    row[name] = converted.value
  }
  return row
}

const keyText = (model: ResourceModel, row: Row) => model.primaryKey.map((name) => String(row[name])).join(',')

/**
 * The pages with the rows of one transaction applied: a row that enters or changes takes its new values in place, one
 * that enters anew goes on top of the first page, as the newest of a list newest first, and one that leaves goes. Undefined when
 * the change cannot be applied from the rows alone, so the list is read again: a row whose fields the stream cannot
 * give, or a new row in a list in another order.
 */
export const applyRows = (data: InfiniteData<ListPage<Row>>, model: ResourceModel, fields: readonly string[], newestFirst: boolean, changes: readonly QueryRowChange[]) => {
  let pages = data.pages
  for (const change of changes) {
    const column = (name: string) => model.fields[name]!.column
    const key = model.primaryKey.map((name) => String(change.key[column(name)] ?? change.values?.[column(name)] ?? '')).join(',')
    if (change.effect === 'leave') {
      pages = pages.map((page) => ({ ...page, items: page.items.filter((item) => keyText(model, item) !== key) }))
      continue
    }
    const row = change.values && rowOf(model, fields, change.values)
    if (!row) return
    const held = pages.some((page) => page.items.some((item) => keyText(model, item) === key))
    if (held) {
      pages = pages.map((page) => ({ ...page, items: page.items.map((item) => (keyText(model, item) === key ? { ...item, ...row } : item)) }))
      continue
    }
    // A row the list holds that changed beyond the pages read, such as an older one, stays unread.
    if (change.effect === 'update') continue
    if (!newestFirst || pages.length === 0) return
    pages = [{ ...pages[0]!, items: [row, ...pages[0]!.items] }, ...pages.slice(1)]
  }
  return { ...data, pages }
}
