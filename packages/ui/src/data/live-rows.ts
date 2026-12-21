import type { InfiniteData } from '@tanstack/react-query'
import type { ListPage, QueryRowChange } from '@protobase/client'
import type { FieldModel, ResourceModel } from '@protobase/schema'

type Row = Record<string, unknown>

// A timestamp as Postgres writes it in text, such as `2026-12-11 14:48:30.26+00`, as the API answers it: ISO 8601.
const isoTime = (text: string) => new Date(text.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')).toISOString()

/**
 * A column's text from the change stream as the API answers the field: an integer as a number, a bigint as text, a
 * boolean, a JSON value parsed, a timestamp in ISO 8601, a relation as the key of the record it points at (`models`),
 * anything else as its text; undefined for a field whose value the stream cannot give as the API does, such as a file,
 * whose URL is made per request, a decimal, a lookup or reader field, which has no column of the row, or a relation to
 * a resource the page does not know.
 */
export const apiValue = (models: Record<string, ResourceModel>, field: FieldModel, text: unknown): { value: unknown } | undefined => {
  if (text === null || text === undefined) return { value: null }
  if (typeof text !== 'string') return
  if (field.type === 'integer') return { value: Number(text) }
  if (field.type === 'boolean') return { value: text === 't' }
  if (field.type === 'json') return { value: JSON.parse(text) as unknown }
  if (field.type === 'timestamp') return { value: isoTime(text) }
  if (field.type === 'relation') {
    const target = field.relation && models[field.relation.resource]
    const key = target?.primaryKey.length === 1 ? target.fields[target.primaryKey[0]!] : undefined
    return key && key.type !== 'relation' ? apiValue(models, key, text) : undefined
  }
  if (field.type === 'file' || field.type === 'decimal' || field.lookup || field.reader) return
  return { value: text }
}

/** A changed row's values by field, of `fields`; undefined when one of them cannot come from the stream. */
export const rowOf = (models: Record<string, ResourceModel>, model: ResourceModel, fields: readonly string[], values: Record<string, unknown>): Row | undefined => {
  const row: Row = {}
  for (const name of fields) {
    const field = model.fields[name]
    if (!field || !(field.column in values)) return
    const converted = apiValue(models, field, values[field.column])
    if (!converted) return
    row[name] = converted.value
  }
  return row
}

// A key's parts as one text, each part as its text, encoded so that no two keys share one, such as `['a,b', 'c']` and `['a', 'b,c']`.
const keyText = (parts: readonly unknown[]) => JSON.stringify(parts.map(String))

const rowKey = (model: ResourceModel, row: Row) => keyText(model.primaryKey.map((name) => row[name]))

// A value of the list's order as a number, by its field's type; undefined where the page cannot order by it.
const sortValue = (field: FieldModel, value: unknown) => {
  if (typeof value === 'number' && field.type === 'integer') return value
  if (typeof value !== 'string' || (field.type !== 'timestamp' && field.type !== 'date')) return
  const time = Date.parse(value)
  return Number.isNaN(time) ? undefined : time
}

// Whether a row's order value changed, by its order where the page can tell one, else by the value itself.
const moved = (field: FieldModel, now: unknown, before: unknown) => {
  const [a, b] = [sortValue(field, now), sortValue(field, before)]
  return a === undefined || b === undefined ? now !== before : a !== b
}

/** What `applyRows` applies the rows to: the page's models, the list's, the fields it reads and those it names by label. */
export type LiveRowsList = {
  models: Record<string, ResourceModel>
  model: ResourceModel
  fields: readonly string[]
  /** The field a list newest first is ordered by; undefined for a list in another order. */
  newestBy?: string
  /** The relations the list reads names of, as `labels` of its pages. */
  labelled: readonly string[]
}

/**
 * The pages with the rows of one transaction applied: a row that enters or changes takes its new values in place, one
 * that enters anew goes on top of the first page, as the newest of a list newest first, and one that leaves goes.
 * Undefined when the change cannot be applied from the rows alone, so the list is read again: the list reads no whole
 * key of its rows, a change names no whole key, a row's fields the stream cannot give, a relation names a record the
 * pages hold no name of, or a row whose place in the order the page cannot tell, such as a new row in a list in another
 * order, one older than the newest held, or a held one whose order value changed.
 */
export const applyRows = (data: InfiniteData<ListPage<Row>>, list: LiveRowsList, changes: readonly QueryRowChange[]) => {
  const { models, model, fields, newestBy, labelled } = list
  if (!model.primaryKey.every((name) => fields.includes(name))) return
  const column = (name: string) => model.fields[name]!.column
  const named = (row: Row) => labelled.every((name) => row[name] === null || row[name] === undefined || data.pages.some((page) => page.labels?.[name]?.[String(row[name])] !== undefined))
  const order = newestBy !== undefined ? model.fields[newestBy] : undefined
  let pages = data.pages
  for (const change of changes) {
    const parts = model.primaryKey.map((name) => change.key[column(name)] ?? change.values?.[column(name)])
    if (parts.some((part) => part === undefined || part === null)) return
    const key = keyText(parts)
    if (change.effect === 'leave') {
      pages = pages.map((page) => ({ ...page, items: page.items.filter((item) => rowKey(model, item) !== key) }))
      continue
    }
    const row = change.values && rowOf(models, model, fields, change.values)
    if (!row || !named(row)) return
    const held = pages.flatMap((page) => page.items).find((item) => rowKey(model, item) === key)
    if (held) {
      if (order && newestBy! in row && moved(order, row[newestBy!], held[newestBy!])) return
      pages = pages.map((page) => ({ ...page, items: page.items.map((item) => (item === held ? { ...item, ...row } : item)) }))
      continue
    }
    // A row the list holds that changed beyond the pages read, such as an older one, stays unread.
    if (change.effect === 'update') continue
    if (!order || pages.length === 0) return
    const newest = pages[0]!.items[0]
    if (newest) {
      const value = sortValue(order, row[newestBy!])
      const top = sortValue(order, newest[newestBy!])
      if (value === undefined || top === undefined || value < top) return
    }
    pages = [{ ...pages[0]!, items: [row, ...pages[0]!.items] }, ...pages.slice(1)]
  }
  return { ...data, pages }
}
