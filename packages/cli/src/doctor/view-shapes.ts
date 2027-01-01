import { threadSort } from '@protobase/layout'
import { parseFilter, type FilterWidgetModel, type GalleryModel, type RecordChartModel, type RecordTrendModel, type RelatedModel, type ResourceModel, type SortSpec, type ThreadSectionModel, type ViewModel } from '@protobase/schema'
import { isGroupChart, layoutItems, navEntries, viewOfList } from '@protobase/schema/internal'
import type { ReadShape } from './read-shape'
import { judged, relatedTermShapes } from './related-term-shapes'
import { all, any, anyOf, compare, configFilter, configSort, InvalidConfigFilter, isTrue, sortText } from './shape-filters'

type Models = Record<string, ResourceModel>

const numberTypes = ['integer', 'bigint', 'decimal']

const request = (resource: string, filter: string | undefined, sort: SortSpec | undefined) => {
  const params = [...(filter ? [`filter=${filter}`] : []), ...(sort ? [`order_by=${sortText(sort)}`] : [])]
  return `GET /${resource}${params.length > 0 ? `?${params.join('&')}` : ''}`
}

/** The order a list opens in, as the app asks for it: the view's sort, or the primary key's when it is sortable, else none. */
export const listSort = (model: ResourceModel, view: ViewModel | undefined): SortSpec | undefined => {
  const first = view?.list?.sort?.[0]
  if (first) return [first]
  const key = model.primaryKey[0]!
  return model.fields[key]?.sortable ? [[key, 'asc']] : undefined
}

// A widget filters the list with the values chosen, and a facets menu counts each value with the other filters applied;
// on a number field the app shows a facets widget as a range too.
const widgetShapes = (model: ResourceModel, widget: FilterWidgetModel, from: string): ReadShape[] => {
  const shape = (request: string, query: ReadShape['query']): ReadShape => ({ resource: model.name, request, from, query })
  const field = (name: string) => model.fields[name]
  if (widget.kind === 'flags') {
    const fields = widget.fields.flatMap((name) => (field(name) ? [field(name)!] : []))
    if (fields.length === 0) return []
    return [
      ...fields.map((flag) => shape(`GET /${model.name}:facets?field=${flag.name}`, { groupBy: flag.name })),
      shape(request(model.name, fields.map((flag) => `${flag.name} = true`).join(' OR '), undefined), { filter: any(fields.map(isTrue)) }),
    ]
  }
  const target = field(widget.field)
  if (!target) return []
  if (widget.kind === 'toggle') return [shape(request(model.name, `${target.name} = true`, undefined), { filter: isTrue(target) })]
  if (widget.kind === 'dateRange') return [shape(request(model.name, `${target.name} >= …`, undefined), { filter: compare(target, '>=') })]
  if (widget.kind === 'range' || numberTypes.includes(target.type)) {
    return [shape(request(model.name, `${target.name} >= … AND ${target.name} <= …`, undefined), { filter: all([compare(target, '>='), compare(target, '<=')]) })]
  }
  return [shape(`GET /${model.name}:facets?field=${target.name}`, { groupBy: target.name }), shape(request(model.name, `${target.name} in (…)`, undefined), { filter: anyOf(target) })]
}

// The section's records match this record's key, or with `through`, the keys the join records hand on.
const relatedShapes = (item: RelatedModel, owner: string, models: Models): ReadShape[] => {
  const target = models[item.resource]
  const match = target?.fields[item.field]
  if (!target || !match) return []
  const from = `related "${item.title}" on the ${owner} record page`
  const filter = configFilter(target, item.filter)
  const sort = configSort(target, item.sort)
  const extra = item.filter ? ` AND (${item.filter})` : ''
  const via = item.through && models[item.through.resource]
  const viaField = via && via.fields[item.through!.field]
  const selects = via && via.fields[item.through!.key ?? via.primaryKey[0]!]
  const join: ReadShape[] = via && viaField
    ? [{ resource: via.name, request: request(via.name, `${viaField.name} = …${item.through!.filter ? ` AND (${item.through!.filter})` : ''}`, undefined), from, query: { filter: all([compare(viaField), configFilter(via, item.through!.filter)]), ...(selects && { selects }) } }]
    : []
  const matched = item.through ? anyOf(match) : compare(match)
  const text = item.through ? `${match.name} in (…)` : `${match.name} = …`
  return [...join, { resource: target.name, request: request(target.name, `${text}${extra}`, sort), from, query: { filter: all([matched, filter]), ...(sort && { sort }) } }]
}

// Sorting by hand reads every record in the order of the resource's position: all of them on the list page, those of
// one parent in its related section.
const handOrderShapes = (model: ResourceModel, view: ViewModel, list: string, models: Models): ReadShape[] => {
  const own = model.position && model.position.within === undefined && model.fields[model.position.field]
  const listed: ReadShape[] = own ? [{ resource: model.name, request: request(model.name, undefined, [[own.name, 'asc']]), from: `${list} sorted by hand`, query: { sort: [[own.name, 'asc']] } }] : []
  const related = layoutItems(view.layout).flatMap((item): ReadShape[] => {
    if (item.kind !== 'related' || item.through || item.from || item.filter) return []
    const target = models[item.resource]
    const position = target?.position
    if (!target || position?.within !== item.field) return []
    const field = target.fields[position.field]
    const match = target.fields[item.field]
    if (!field || !match) return []
    const sort: SortSpec = [[field.name, 'asc']]
    return [{ resource: target.name, request: request(target.name, `${match.name} = …`, sort), from: `related "${item.title}" on the ${model.name} record page, sorted by hand`, query: { filter: compare(match), sort } }]
  })
  return [...listed, ...related]
}

// A gallery reads its photos for the one record on the page, in their order.
const galleryShapes = (item: GalleryModel, owner: string, models: Models): ReadShape[] => {
  const holder = item.photos && models[item.photos.resource]
  const field = holder?.fields[item.photos!.field]
  if (!holder || !field) return []
  const sort = configSort(holder, item.photos!.sort)
  return [{ resource: holder.name, request: request(holder.name, `${field.name} = …`, sort), from: `gallery "${item.title}" on the ${owner} record page`, query: { filter: compare(field), ...(sort && { sort }) } }]
}

// A chart or trend of related records groups the records of the one record on the page by their time.
const recordChartShapes = (item: RecordChartModel | RecordTrendModel, owner: string, models: Models): ReadShape[] => {
  const target = models[item.resource]
  const field = target?.fields[item.field]
  if (!target || !field || !target.fields[item.at]) return []
  return [{ resource: target.name, request: `GET /${target.name}:aggregate?group_by=${item.at}&filter=${field.name} = …`, from: `${item.kind} "${item.title}" on the ${owner} record page`, query: { filter: compare(field), groupBy: item.at } }]
}

// The latest records of the one record on the page, newest first, such as a conversation's messages or tool calls.
const latestShapes = (source: { resource: string; field: string; time: string }, from: string, models: Models): ReadShape[] => {
  const target = models[source.resource]
  const field = target?.fields[source.field]
  if (!target || !field || !target.fields[source.time]) return []
  const sort = configSort(target, threadSort(source.time))
  return [{ resource: target.name, request: request(target.name, `${field.name} = …`, sort), from, query: { filter: compare(field), ...(sort && { sort }) } }]
}

// A record's conversation reads its latest messages and as many of its tool calls.
const threadShapes = (item: ThreadSectionModel, owner: string, models: Models): ReadShape[] => {
  const from = `thread "${item.title}" on the ${owner} record page`
  return [...latestShapes(item, from, models), ...(item.calls ? latestShapes(item.calls, from, models) : [])]
}

// A conversation page reads its tool calls as a thread does, and the cards of a page of messages at once.
const conversationShapes = (view: ViewModel, models: Models): ReadShape[] => {
  if (!view.record || !('conversation' in view.record)) return []
  const { calls, cards } = view.record.conversation
  const from = `the ${view.resource} conversation page`
  const holder = cards && models[cards.resource]
  const field = holder?.fields[cards!.field]
  return [
    ...(calls ? latestShapes(calls, from, models) : []),
    ...(holder && field ? [{ resource: holder.name, request: request(holder.name, `${field.name} in (…)`, undefined), from, query: { filter: anyOf(field) } }] : []),
  ]
}

const displayShapes = (model: ResourceModel, view: ViewModel, models: Models): ReadShape[] =>
  (view.list?.displays ?? []).flatMap((display): ReadShape[] => {
    if (display.kind === 'map') {
      const latitude = model.fields[display.latitude]
      const longitude = model.fields[display.longitude]
      if (!latitude || !longitude) return []
      const filter = all([compare(latitude, '>='), compare(latitude, '<='), compare(longitude, '>='), compare(longitude, '<=')])
      return [{ resource: model.name, request: `GET /${model.name}:map?filter=${latitude.name} >= … AND ${latitude.name} <= … AND ${longitude.name} >= … AND ${longitude.name} <= …`, from: `the map display "${display.name}"`, query: { filter } }]
    }
    // Each column of a board is the list with its value added, in the list's order, or its rank's: the position of records ordered as one
    if (display.kind === 'board') {
      const by = model.fields[display.by]
      if (!by) return []
      const rank = model.position && model.position.within === undefined ? model.fields[model.position.field] : undefined
      const sort: SortSpec | undefined = rank ? [[rank.name, 'asc']] : listSort(model, view)
      return [{ resource: model.name, request: request(model.name, `${by.name} = …`, sort), from: `the board display "${display.name}"`, query: { filter: compare(by), ...(sort && { sort }) } }]
    }
    // A calendar or a timeline is the list on the days it shows: records starting in them, or starting before and ending in them
    if (display.kind === 'calendar' || display.kind === 'timeline') {
      const start = model.fields[display.start]
      if (!start) return []
      const end = display.end === undefined ? undefined : model.fields[display.end]
      const sort: SortSpec = [[start.name, 'asc']]
      const within = all([compare(start, '>='), compare(start, '<')])!
      const filter = end ? any([within, all([compare(start, '<'), compare(end, '>=')])!]) : within
      const text = end ? `(${start.name} >= … AND ${start.name} < …) OR (${start.name} < … AND ${end.name} >= …)` : `${start.name} >= … AND ${start.name} < …`
      return [{ resource: model.name, request: request(model.name, text, sort), from: `the ${display.kind} display "${display.name}"`, query: { filter, sort } }]
    }
    const photos = display.kind === 'cards' ? display.photos : undefined
    const holder = photos && models[photos.resource]
    const field = holder?.fields[photos!.field]
    if (!holder || !field) return []
    const sort = configSort(holder, photos!.sort)
    return [{ resource: holder.name, request: request(holder.name, `${field.name} in (…)`, sort), from: `the photos of the ${model.name} cards`, query: { filter: anyOf(field), ...(sort && { sort }) } }]
  })

// Each saved search lists its records newest first and counts those after the user last looked.
const searchesShapes = (view: ViewModel, models: Models): ReadShape[] => {
  const unseen = view.searchesOf?.unseen
  const target = view.searchesOf && models[view.searchesOf.resource]
  const field = unseen && target?.fields[unseen.field]
  if (!target || !field) return []
  const sort: SortSpec = [[field.name, 'desc']]
  return [{ resource: target.name, request: request(target.name, `${field.name} > …`, sort), from: `the new records of each saved search of ${view.resource}`, query: { filter: compare(field, '>'), sort } }]
}

// A chart per value groups the list's records by its field; a chart over time reads its buckets, which no rule judges.
const chartShapes = (model: ResourceModel, view: ViewModel, list: string): ReadShape[] => {
  const chart = view.chart
  if (!chart || !isGroupChart(chart) || !model.fields[chart.groupBy]) return []
  return [{ resource: model.name, request: `GET /${model.name}:aggregate?group_by=${chart.groupBy}`, from: `${list}'s chart`, query: { groupBy: chart.groupBy } }]
}

// A list read with a filter the config writes, and the reads its `related()` terms make beside it
const filterShapes = (model: ResourceModel, source: string | undefined, sort: SortSpec | undefined, from: string, models: Models): ReadShape[] => {
  const parsed = parseFilter(source ?? '')
  if (!parsed.ok) return []
  const { terms, filter } = judged(model, parsed.ast)
  return [
    { resource: model.name, request: request(model.name, source, sort), from, query: { ...(filter && { filter }), ...(sort && { sort }) } },
    ...terms.flatMap((term) => relatedTermShapes(term, models, from)),
  ]
}

// The same, or nothing for a malformed filter, which doctor's view checks report
const filteredShapes: typeof filterShapes = (...read) => {
  try {
    return filterShapes(...read)
  } catch (error) {
    if (error instanceof InvalidConfigFilter) return []
    throw error
  }
}

const recentShapes = (model: ResourceModel, view: ViewModel, list: string | undefined, models: Models): ReadShape[] => {
  const recent = view.nav?.recent
  const from = `the recent records in the sidebar${list === undefined ? '' : ` of list "${list}"`}`
  return recent ? filteredShapes(model, recent.filter, configSort(model, recent.orderBy) ?? listSort(model, view), from, models) : []
}

// The list's first read: in its order, and with the filter it opens with, if any
const openingShapes = (model: ResourceModel, view: ViewModel, list: string, sort: SortSpec | undefined, models: Models): ReadShape[] => {
  const source = view.list?.filter
  if (!source) return [{ resource: model.name, request: request(model.name, undefined, sort), from: `${list}'s order`, query: { ...(sort && { sort }) } }]
  return filteredShapes(model, source, sort, `${list} as it opens`, models)
}

// What a list page reads: its list in its order, its filter widgets and their counts, its displays and its chart
const listShapes = (model: ResourceModel, view: ViewModel, list: string, models: Models): ReadShape[] => [
  ...openingShapes(model, view, list, listSort(model, view), models),
  ...view.filters.flatMap((widget) => widgetShapes(model, widget, `${list}'s ${widget.kind === 'dateRange' ? 'date range' : widget.kind} filter`)),
  ...displayShapes(model, view, models),
  ...chartShapes(model, view, list),
]

/**
 * The reads a view's pages make: its list in its order, the filter widgets and their counts, its chart per value, its displays' maps,
 * board columns and photos, the records of its related sections, charts and conversations, the tool calls and cards of its conversation page and the photos of its galleries, the recent records in the sidebar, a saved search's new records and the records sorted by hand.
 */
export const viewShapes = (view: ViewModel, models: Models): ReadShape[] => {
  const model = models[view.resource]
  if (!model) return []
  const list = view.roles ? `the ${model.name} list for ${view.roles.join(', ')}` : `the ${model.name} list`
  return [
    ...listShapes(model, view, list, models),
    ...(view.lists ?? []).flatMap((named) => listShapes(model, viewOfList(view, named.name)!, `${list} "${named.name}"`, models)),
    ...layoutItems(view.layout).flatMap((item) => (item.kind === 'related' ? relatedShapes(item, model.name, models) : item.kind === 'gallery' ? galleryShapes(item, model.name, models) : item.kind === 'chart' || item.kind === 'trend' ? recordChartShapes(item, model.name, models) : item.kind === 'thread' ? threadShapes(item, model.name, models) : [])),
    ...conversationShapes(view, models),
    ...navEntries(view).flatMap(({ list: named, entry }) => recentShapes(model, entry, named, models)),
    ...searchesShapes(view, models),
    ...handOrderShapes(model, view, list, models),
  ]
}
