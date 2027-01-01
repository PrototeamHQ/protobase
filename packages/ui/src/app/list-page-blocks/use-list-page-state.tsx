import { Download, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { createWhere, type FilterExpr, type ResourceModel } from '@protobase/schema'
import { isGroupChart, tableDisplay, viewOfList } from '@protobase/schema/internal'
import { usePageScroll, useTitleInBar } from '../../app-shell'
import { ActiveFilterChips, FilterSection, activeChips, emptyFilterState, removeChip, type FilterState } from '../../filter-panel'
import { useIsDesktop, useIsXs } from '../../lib/use-media-query'
import { columnsFromModel } from '../../live/columns-from-model'
import { stateToText, textToState } from '../../live/filter-string'
import { humanize } from '../../live/naming'
import { useFilterConfig } from '../../live/use-filter-config'
import { useLiveRows } from '../../live/use-live-rows'
import { widgetFields } from '../../live/view-fields'
import { ListActionButton, type ListAction } from '../list-action-button'
import { useDeleteFlow } from '../delete/use-delete-flow'
import { useRestore } from '../delete/use-restore'
import { createOffered } from '../create/create-offered'
import { useImportAction } from '../import/use-import-action'
import { exportOffered } from '../export/export-options'
import { useExportFlow } from '../export/use-export-flow'
import { boardRank } from '../displays/board-columns'
import { DisplaySwitch, SortMenu } from '../displays/display-controls'
import { firstCardsDisplay, listDisplayChoices, loadedFields, shownListDisplay } from '../displays/list-displays'
import { displayBatches } from '../displays/display-batches'
import { useDisplayRows } from '../displays/use-display-rows'
import { useListScroll } from '../list-scroll'
import { ListChart } from '../list-chart'
import { ListGroupChart } from '../list-group-chart'
import { ListSearch } from '../list-search'
import { useAdminMeta, usePermissions } from '../meta-gate'
import { useAppAddress, AppLink, type ListAddress } from '../use-app-address'
import { withFieldTypeCells } from '../field-types/field-type-cells'
import { withRelationTitleCells } from '../titles/relation-title-cells'
import { useRecordTitle } from '../titles/record-titles'
import { relatedColumnLoads } from '../related-dots/dot-card'
import { withRelatedDotsColumns } from '../related-dots/related-dots-columns'
import { builtInFields } from '../field-types/built-in-fields'
import { facetNames, filterChips } from '../searches/saved-search'
import { useSaveSearchActions } from '../searches/use-save-search-actions'
import { useListActions } from '../list-actions/use-list-actions'
import { dragsRank, listHandOrder } from '../hand-order/hand-order'
import { reorderAction } from '../hand-order/reorder-button'
import { text } from '../list-messages'
import { useListDisplays } from './use-list-displays'
import type { ListPageValue } from './list-page-context'

const where = createWhere()
const searchText = (extras: FilterExpr[]) => extras.find((clause) => clause.kind === 'search')

export type ListPageInput = {
  model: ResourceModel
  address: ListAddress
  /** A filter every load adds to the address's, which the address never shows: the records among the user's saved ones. */
  scope?: FilterExpr
  /** The title and the line under it, instead of the view's; the list of saved records takes its own resource's. */
  heading?: { title: string; subtitle?: string }
  /** The block types the page's tree places. */
  placed: ReadonlySet<string>
}

/**
 * A list page's state from its address and its view: the filter, the sort and the display the address names, the one
 * paged read that serves the table and every display, the actions the caller may use and their dialogs.
 */
export const useListPageState = ({ model, address, scope, heading, placed }: ListPageInput): ListPageValue => {
  const meta = useAdminMeta()
  const { set } = useAppAddress()
  const resource = model.name
  const view = viewOfList(meta.views[resource], address.list)
  const fields = useMemo(() => widgetFields(view, model), [view, model])
  const fieldTypes = builtInFields
  const columns = useMemo(() => withRelatedDotsColumns(withRelationTitleCells(withFieldTypeCells(columnsFromModel(model, view), model, view, fieldTypes), model, meta.resources, meta.views), model, view, meta.resources, meta.views), [model, view, fieldTypes, meta.resources, meta.views])

  const filterText = address.filter
  const parsed = useMemo(() => textToState(fields, filterText), [fields, filterText])
  const state: FilterState = parsed.ok ? parsed.state : emptyFilterState
  const extras = parsed.ok ? parsed.extras : []
  const { orderBy, filterLayout: layout } = address
  const desktop = useIsDesktop()
  const xs = useIsXs()

  const scoped = scope ? [...extras, scope] : extras
  const titleOf = useRecordTitle()
  const config = useFilterConfig({ model, resources: meta.resources, views: meta.views, view, state, extras: scoped, titleOf })
  const loadFilter = scope ? stateToText(fields, state, scoped) : parsed.ok ? filterText : ''
  // One load serves the table and every display, labelled for the relations any of them shows
  const loaded = useMemo(() => loadedFields(model, view, columns.map((column) => column.id)), [model, view, columns])
  const related = useMemo(() => relatedColumnLoads(view, meta.resources, meta.views, loaded), [view, meta.resources, meta.views, loaded])
  const display = shownListDisplay(model, view, address.display)
  // The cards the page draws read their lists and counts once per page of rows: the display shown's, or the view's
  // first cards where the page places them beside another display; a board reads per column
  const batched = display?.kind !== 'cards' && placed.has('ListCards') ? firstCardsDisplay(view) : display
  const batches = useMemo(() => (batched?.kind === 'board' ? [] : displayBatches(model, view, batched, meta.resources)), [model, view, batched, meta.resources])
  const rows = useLiveRows({ resources: meta.resources, views: meta.views, model, columns: loaded, filter: loadFilter, orderBy, related, batches })
  const permissions = usePermissions(resource)
  // Reordering by hand shows every record in their order, so neither a saved list's scope nor the filters apply
  const handOrder = scope ? undefined : listHandOrder(model, permissions)
  const [sorting, setSorting] = useState(false)
  const handSorting = sorting && handOrder !== undefined
  // A list that turns `drag.rank` on drags its table's rows while it shows them all in their order, without Reorder
  const ranks = !handSorting && dragsRank(view, handOrder, orderBy, loadFilter)
  const dragging = !display && ranks
  // The table, the cards, a board, a calendar, a timeline, a frame's display and the records sorted by hand are as tall as all their rows and
  // scroll with the page, a table or cards the page places by themselves too; the map alone fills the screen
  const pageScroll = handSorting || display?.kind !== 'map' || placed.has('ListTable') || placed.has('ListCards')
  usePageScroll(pageScroll)
  // A frame's display pages through the rows with `loadMore`; the table and cards scroll through them, and the map asks
  // for the records in its view
  const displayRows = useDisplayRows(model, rows.page, rows.key, display?.kind === 'frame')
  const scroll = useListScroll()

  const singular = view?.names?.singular ?? humanize(resource)
  const restore = useRestore(model)
  const { go } = useAppAddress()
  const remove = useDeleteFlow({ model, view, restore, onReview: (deleted) => go({ kind: 'record', resource, key: deleted.key }) })
  // The view's named actions join the row menu and the selection's
  const named = useListActions(model)

  const setFilter = (next: FilterState, nextExtras = extras) => set({ filter: stateToText(fields, next, nextExtras) })
  const search = searchText(extras)
  const commitSearch = (text: string) => {
    const others = extras.filter((clause) => clause.kind !== 'search')
    setFilter(state, text ? [...others, where.search(text)] : others)
  }
  const plural = view?.names?.plural ?? humanize(resource)
  // A calendar and a timeline are in time order, and a board of ranked records in their rank, so none has a sort
  const sorted = display?.kind === 'calendar' || display?.kind === 'timeline' || (display?.kind === 'board' && boardRank(model)) ? undefined : display
  const sortMenu = sorted && <SortMenu model={model} view={view} display={sorted} orderBy={orderBy} onChange={(next) => set({ orderBy: next })} />
  const searchBox = model.search?.length ? <ListSearch value={search?.kind === 'search' ? search.text : ''} onCommit={commitSearch} placeholder={text('searchPlural', { plural })} className={desktop ? undefined : 'min-h-11'} /> : null
  const chips = activeChips(config, state)
  const chipsRow = <ActiveFilterChips scroll chips={chips} onRemove={(key) => setFilter(removeChip(state, key))} onClear={() => setFilter(emptyFilterState)} />
  const sheetSort = sorted && (
    <FilterSection title={text('sort')}>
      <SortMenu model={model} view={view} display={sorted} orderBy={orderBy} onChange={(next) => set({ orderBy: next })} className="min-h-11 w-full" />
    </FilterSection>
  )
  const create: ListAction | undefined =
    !scope && createOffered(view, meta.pages, permissions)
      ? { name: text('newRecord', { singular }), icon: Plus, primary: true, render: (item) => <AppLink to={{ kind: 'create', resource }} {...item} /> }
      : undefined
  // A filtered list can be saved as a search, which shows what it filters on as the chips read
  const savable = view?.saveSearch && !scope && parsed.ok && filterText ? view.saveSearch : undefined
  const saveSearch = useSaveSearchActions({ model, view, search: savable, filter: filterText, chips: savable ? filterChips(model, view, filterText, facetNames(config)) : [] })
  const exportFlow = useExportFlow({ model, view, resources: meta.resources, views: meta.views, plural, filter: loadFilter, orderBy })
  // On a phone the button is its icon alone, so that the title's buttons keep to one row
  const exportAction: ListAction = { name: text('export'), icon: Download, iconOnPhone: true, onRun: () => exportFlow.open() }
  const importing = useImportAction(model)
  const actions = [
    ...(handOrder && !dragging ? [reorderAction(handSorting, setSorting)] : []),
    ...saveSearch.actions,
    ...(importing && !scope ? [importing.action] : []),
    ...(exportOffered(view) ? [exportAction] : []),
  ]
  const shownHeading = heading ?? { title: plural, ...(view?.help !== undefined && { subtitle: view.help }) }
  const titleInBar = useTitleInBar(shownHeading.title)
  const displaySwitch: ListPageValue['displaySwitch'] = ({ menu, touch }) => !handSorting && <DisplaySwitch view={view} choices={listDisplayChoices(model, view, xs)} value={display?.name ?? tableDisplay} onChange={(name) => set({ display: name })} menu={menu} {...(touch && { menuClassName: 'min-h-11' })} />
  const chart =
    view?.chart &&
    !handSorting &&
    (isGroupChart(view.chart) ? (
      <ListGroupChart model={model} view={view} chart={view.chart} plural={plural} filter={loadFilter} />
    ) : (
      <ListChart resource={resource} chart={view.chart} title={text('created', { plural })} filter={loadFilter} />
    ))

  const displays = useListDisplays({
    model,
    view,
    address,
    display,
    rows,
    loaded,
    loadFilter,
    columns,
    displayRows,
    scroll,
    handOrder,
    handSorting,
    dragging,
    ranks,
    remove,
    exportFlow,
    named,
    permissions,
    empty: { plural, search: search?.kind === 'search' ? search.text : '', filtered: chips.length > 0, scoped: Boolean(scope) || extras.some((clause) => clause.kind !== 'search'), create: create && <ListActionButton action={create} />, clearSearch: () => commitSearch(''), clearFilters: () => setFilter(emptyFilterState) },
  })

  return {
    model,
    view,
    placed,
    desktop,
    handSorting,
    dialogs: (
      <>
        {remove.dialogs}
        {exportFlow.dialogs}
        {named.prompt}
        {saveSearch.dialogs}
        {importing?.dialog}
      </>
    ),
    heading: shownHeading,
    displaySwitch,
    actions,
    ...(create && { create }),
    filtersInHeader: titleInBar && !handSorting && placed.has('ListHeader') && placed.has('ListFilters'),
    ...(!parsed.ok && { filterProblem: new Error(parsed.errors.map((error) => error.message).join('; ')) }),
    ...(rows.error && { rowsProblem: rows.error }),
    tableShown: !display,
    filters: { config, layout, value: state, onChange: (next) => setFilter(next) },
    activeCount: chips.length,
    search: searchBox,
    sort: { menu: sortMenu, sheet: sheetSort },
    chips: chipsRow,
    chart,
    ...displays,
    pageScroll,
  }
}
