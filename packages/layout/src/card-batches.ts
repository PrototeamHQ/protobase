import { printFilter, where, type FilterExpr, type ResourceModel } from '@protobase/schema'
import { pointerOf } from './element-at'
import { allOf, filterLiteral, filterText, sortText } from './list-query'
import { defaultSort, defaultSource, maxPerPage } from './list-blocks'
import { isLayoutNode, type LayoutNode, type LayoutValue } from './node'
import { ownName, ownTreeFields } from './own-record-tree'
import { newSlots, parseSlotted, slotOf } from './plan-slots'
import { Column } from './elements'

// What a tree drawn once per record of a list's page reads beside that page, such as a card's related records: each of
// its list blocks and counts is read once for the whole page, its records' values in one `in()` list, and each record
// takes its own rows from that read. Nothing in the tree reads per record.

/** The most cards a list loads at once: one page of the list API that cards draw from. */
export const cardPageSize = 40

/** The most records a list block in a card shows, so a page of cards reads its lists in one page of the API. */
export const cardListLimit = Math.floor(maxPerPage / cardPageSize)

/**
 * One read of a page of records: the records of `resource` whose `by` holds a value of each record's own `source`,
 * filtered by `filter` and in `orderBy`. A `many` list keeps the first `perPage` per value; an `array` list's `source`
 * is a JSON list of keys, each record's rows being those among them; a `count` is how many there are per value. `block`
 * is the element's place in the tree, as a JSON Pointer from its root.
 */
export type PageBatch =
  | { kind: 'many'; block: string; resource: string; by: string; source: string; filter?: string; orderBy: string; perPage: number; fields: string[] }
  | { kind: 'array'; block: string; resource: string; by: string; source: string; filter?: string; orderBy: string; perPage: number; fields: string[] }
  | { kind: 'count'; block: string; resource: string; by: string; source: string; filter?: string }

const text = (value: LayoutValue | undefined) => (typeof value === 'string' ? value : undefined)

const conjuncts = (node: FilterExpr): FilterExpr[] => (node.kind === 'and' ? node.args.flatMap(conjuncts) : [node])

/**
 * A count's tie to the record around it, `field = {{name}}`, a field of that record's own, and the rest of its filter,
 * which holds no other `{{path}}`; `undefined` for a filter that is not one such tie and plain terms.
 */
export const countTie = (filter: string | undefined): { by: string; source: string; filter?: string } | undefined => {
  // A filter that writes a slot's stand-in itself, such as "__pb_slot_0__", cannot be told from its slots, so it ties nothing
  if (filter?.includes('__pb_slot_')) return
  const slots = newSlots()
  const parsed = parseSlotted(filter, slots)
  if (!parsed) return
  const ties: Array<{ by: string; source: string }> = []
  const rest: FilterExpr[] = []
  for (const term of conjuncts(parsed)) {
    const path = term.kind === 'compare' && term.op === '=' && term.field.kind === 'field' && term.field.path.length === 1 ? slotOf(slots, (term.value as { value?: unknown }).value) : undefined
    const name = path === undefined ? undefined : ownName(path)
    if (term.kind === 'compare' && name !== undefined && term.field.kind === 'field') ties.push({ by: term.field.path[0]!, source: name })
    else rest.push(term)
  }
  const others = rest.length === 0 ? undefined : printFilter(rest.length === 1 ? rest[0]! : where.and(...rest))
  // The tie takes the one slot; any other slot is in the rest, which must hold none
  if (ties.length !== 1 || slots.paths.size > 1) return
  return { ...ties[0]!, ...(others !== undefined && { filter: others }) }
}

// The fields of `model` the children of a list block read of its records, with the key and the field it is read by
const childFields = (node: LayoutNode, model: ResourceModel, by: string) => [...new Set([...model.primaryKey, by, ...ownTreeFields(Column({ children: node.children }), model)])]

/** Whether a count's tie is a date or a time field of `model`, which the API's grouped count reads by period, not by value. */
export const datedTie = (model: ResourceModel, by: string) => ['date', 'timestamp'].includes(model.fields[by]?.type ?? '')

const batchOf = (node: LayoutNode, block: string, models: Readonly<Record<string, ResourceModel>>): PageBatch | undefined => {
  if (node.custom) return
  const { props } = node
  if (node.type === 'ReferenceManyField' || node.type === 'ReferenceArrayField') {
    const model = models[String(props.reference)]
    if (!model) return
    const many = node.type === 'ReferenceManyField'
    const by = many ? String(props.target) : model.primaryKey[0]!
    // A source of a record further out, such as `../id`, is no value of the page's records: the block reads by itself
    const source = ownName(text(props.source) ?? (many ? defaultSource : ''))
    if (source === undefined) return
    const filter = filterText(props.filter)
    return {
      kind: many ? 'many' : 'array',
      block,
      resource: model.name,
      by,
      source,
      ...(filter !== undefined && { filter }),
      orderBy: sortText(props.sort) ?? defaultSort(model.primaryKey[0]!),
      perPage: typeof props.perPage === 'number' ? props.perPage : cardListLimit,
      fields: childFields(node, model, by),
    }
  }
  if (node.type === 'Stat' && typeof props.resource === 'string' && models[props.resource]) {
    const tie = countTie(text(props.filter))
    // A count by a date or a time takes no grouped read per value, as the API groups those by period: it counts by itself
    if (tie && datedTie(models[props.resource]!, tie.by)) return
    return tie && { kind: 'count', block, resource: props.resource, ...tie }
  }
}

/**
 * The reads a tree drawn once per record of a page makes for the whole page: those of its list blocks and counts tied
 * to the record around them, by their place from `at`, the tree's own place. A list block's records are its own, so
 * nothing inside one is read by the page.
 */
export const pageBatches = (tree: LayoutNode, models: Readonly<Record<string, ResourceModel>>, at = ''): PageBatch[] => {
  const batch = batchOf(tree, at, models)
  if (batch) return [batch]
  // Its element props are drawn too, such as a Show's fallback, and so read as its children do
  const inProps = Object.entries(tree.props).flatMap(([name, value]) => {
    if (isLayoutNode(value)) return pageBatches(value, models, pointerOf(at, 'props', name))
    if (Array.isArray(value)) return value.flatMap((item, index) => (isLayoutNode(item) ? pageBatches(item, models, pointerOf(pointerOf(at, 'props', name), index)) : []))
    return []
  })
  return [...tree.children.flatMap((child, index) => (typeof child === 'string' ? [] : pageBatches(child, models, pointerOf(at, 'children', index)))), ...inProps]
}

/** The values of the page's records a read takes, once each: their `source`, or for an `array` list the keys in it. */
export const batchValues = (batch: PageBatch, records: ReadonlyArray<Record<string, unknown>>): Array<string | number | boolean> => {
  const values = records.flatMap((record): Array<string | number | boolean> => {
    const value = record[batch.source]
    // An array list's keys are texts or numbers; a list or count tied by a field of the record may tie by a boolean too
    if (batch.kind === 'array') return (Array.isArray(value) ? value : []).filter((item): item is string | number => typeof item === 'string' || typeof item === 'number')
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? [value] : []
  })
  return [...new Set(values)]
}

/** The read's filter for the page's `values`: `by` among them and its own filter; `undefined` when there are none. */
export const batchFilter = (batch: PageBatch, values: ReadonlyArray<string | number | boolean>) =>
  values.length === 0 ? undefined : allOf(`in(${batch.by}, ${values.map(filterLiteral).join(', ')})`, batch.filter)

const same = (a: unknown, b: unknown) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b)

/** One record's rows of a list read for its page, in the read's order: the first `perPage` that are its own. */
export const batchRows = (batch: Exclude<PageBatch, { kind: 'count' }>, record: Record<string, unknown>, rows: ReadonlyArray<Record<string, unknown>>) => {
  const value = record[batch.source]
  const own = batch.kind === 'array' ? (row: Record<string, unknown>) => Array.isArray(value) && value.some((key) => same(key, row[batch.by])) : (row: Record<string, unknown>) => same(value, row[batch.by])
  return rows.filter(own).slice(0, batch.perPage)
}

/** One record's count of a count read for its page, from its groups `{ value, count }`: 0 when its value has none. */
export const batchCount = (batch: Extract<PageBatch, { kind: 'count' }>, record: Record<string, unknown>, groups: ReadonlyArray<{ value: unknown; count: number }>) =>
  groups.find((group) => same(group.value, record[batch.source]))?.count ?? 0
