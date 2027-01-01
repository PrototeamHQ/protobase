import { readFilterErrors } from '@protobase/layout'
import type { FilterWidgetModel, ResourceModel, ViewModel } from '@protobase/schema'
import { isGroupChart, viewOfList, withLookups } from '@protobase/schema/internal'
import { standInErrors } from './view-stand-in'

const widgetName: Record<FilterWidgetModel['kind'], string> = { facets: 'facets filter', range: 'range filter', dateRange: 'date range filter', toggle: 'toggle', flags: 'flags filter' }

// The API filters, counts and draws a chart only by filterable fields.
const filterableErrors = (model: ResourceModel, names: string[], what: string) =>
  names.flatMap((name) => {
    const field = Object.hasOwn(model.fields, name) ? model.fields[name]! : undefined
    if (!field) return [`${what} names "${name}", which is not a field of ${model.name}`]
    return field.filterable ? [] : [`${what} uses "${name}", which is not filterable, so the API refuses it: mark "${name}" .filterable()`]
  })

const listSortErrors = (model: ResourceModel, view: ViewModel) =>
  (view.list?.sort ?? []).flatMap(([name]) => {
    const field = Object.hasOwn(model.fields, name) ? model.fields[name]! : undefined
    if (!field) return [`the list sorts by "${name}", which is not a field of ${model.name}`]
    return field.sortable ? [] : [`the list sorts by "${name}", which is not sortable, so the API refuses it: mark "${name}" .sortable()`]
  })

// The list's opening filter must parse and name filterable fields and valid values, as the API will check it.
const listFilterErrors = (model: ResourceModel, view: ViewModel, models: Readonly<Record<string, ResourceModel>>) =>
  view.list?.filter === undefined ? [] : readFilterErrors(models, model, view.list.filter).map((error) => `the list's filter: ${error}`)

// The filter of the sidebar's recent records, which the API checks as it does the list's.
const recentFilterErrors = (model: ResourceModel, view: ViewModel, models: Readonly<Record<string, ResourceModel>>) =>
  view.nav?.recent?.filter === undefined ? [] : readFilterErrors(models, model, view.nav.recent.filter).map((error) => `nav.recent filter: ${error}`)

// The list's search box searches the resource's search fields, whatever the view names.
const searchErrors = (model: ResourceModel, view: ViewModel) =>
  (view.list?.search ?? [])
    .filter((name) => !(model.search ?? []).includes(name))
    .map((name) => `the list searches "${name}", which ${model.name} does not search: add it to the resource's .search(...)`)

/**
 * What a view asks the API for that its resource does not allow, which the API refuses only once a page asks: a filter
 * widget or the chart on a field that is not `.filterable()`, a list sorted by one that is not `.sortable()`, a list filter or one of the sidebar's recent records that does not parse or check, and a list
 * search on a field the resource does not search. `models` are the resources a `related()` term of a filter may read. The server's startup checks the rest of a view.
 */
const viewQueryErrors = (view: ViewModel, model: ResourceModel, models: Readonly<Record<string, ResourceModel>>): string[] => [
  ...view.filters.flatMap((widget) => filterableErrors(model, widget.kind === 'flags' ? widget.fields : [widget.field], `the ${widgetName[widget.kind]}`)),
  ...(view.chart ? filterableErrors(model, [isGroupChart(view.chart) ? view.chart.groupBy : view.chart.field], 'the chart') : []),
  ...listSortErrors(model, view),
  ...listFilterErrors(model, view, models),
  ...recentFilterErrors(model, view, models),
  ...searchErrors(model, view),
]

/** Throws one error listing what every view asks for that its resource does not allow, and every view whose records stand in for another resource's; views of unknown resources are left to the other checks. */
export const checkViewQueries = (models: ResourceModel[], views: ViewModel[]) => {
  const byName = Object.fromEntries(models.map((model) => [model.name, withLookups(model)]))
  const problems = views.flatMap((view) => {
    const model = byName[view.resource]
    if (!model) return []
    return [
      ...[...viewQueryErrors(view, model, byName), ...standInErrors(view, model)].map((problem) => `View "${view.resource}": ${problem}`),
      ...(view.lists ?? []).flatMap((named) => viewQueryErrors(viewOfList(view, named.name)!, model, byName).map((problem) => `View "${view.resource}" list "${named.name}": ${problem}`)),
    ]
  })
  if (problems.length > 0) throw new Error(`The views ask for what their resources do not allow:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
