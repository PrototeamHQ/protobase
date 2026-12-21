import type { ReactNode } from 'react'
import type { ListDisplayModel, ResourceModel, ViewModel } from '@protobase/schema'
import { useAuth } from '../../auth'
import { DataGrid, pinnedStorageKey, type ColumnSpec, type GridRow } from '../../data-grid'
import { listColumnNames } from '../../live/columns-from-model'
import { recordKey, recordTitleField } from '../../live/model-helpers'
import { humanize } from '../../live/naming'
import type { useLiveRows } from '../../live/use-live-rows'
import type { DeleteTarget, useDeleteFlow } from '../delete/use-delete-flow'
import { exportOffered, exportsSelection } from '../export/export-options'
import type { useExportFlow } from '../export/use-export-flow'
import { ListCards } from '../displays/list-cards'
import { MapDisplay } from '../displays/map-display'
import { BoardDisplay, CalendarDisplay, TimelineDisplay } from '../displays/lazy-displays'
import { FrameListDisplay } from '../displays/frame-list-display'
import { displayRow, firstCardsDisplay } from '../displays/list-displays'
import type { useDisplayRows } from '../displays/use-display-rows'
import { HandSortedList } from '../hand-order/hand-sorted-list'
import { ListEmpty } from '../list-empty'
import { listEmptyState } from '../list-empty-state'
import type { useListActions } from '../list-actions/use-list-actions'
import { useListCellEditor } from '../list-edit/use-list-cell-editor'
import { parseSort, sortToOrderBy } from '../list-order'
import type { useListScroll } from '../list-scroll'
import { navItemId } from '../nav-from-meta'
import type { ResourcePermissions } from '@protobase/client'
import { can, rowAllows } from '../permissions'
import { useSeedRecord } from '../record-preview'
import { useAppAddress, type ListAddress } from '../use-app-address'
import { text } from '../list-messages'

type Input = {
  model: ResourceModel
  view: ViewModel | undefined
  address: ListAddress
  display: ListDisplayModel | undefined
  rows: ReturnType<typeof useLiveRows>
  loaded: string[]
  loadFilter: string
  columns: ColumnSpec[]
  displayRows: ReturnType<typeof useDisplayRows>
  scroll: ReturnType<typeof useListScroll>
  handOrder: string | undefined
  handSorting: boolean
  dragging: boolean
  /** Whether the table drags its rows by rank (`drag.rank`), wherever the page places it. */
  ranks: boolean
  remove: ReturnType<typeof useDeleteFlow>
  exportFlow: ReturnType<typeof useExportFlow>
  named: ReturnType<typeof useListActions>
  permissions: ResourcePermissions
  /** What an empty list says and offers: clear its search or its filters, or create its first record. */
  empty: { plural: string; search: string; filtered: boolean; scoped: boolean; create: ReactNode; clearSearch: () => void; clearFilters: () => void }
}

/** A list page's displays from its one read: its table, the view's first cards, and the display the address picks. */
export const useListDisplays = ({ model, view, address, display, rows, loaded, loadFilter, columns, displayRows, scroll, handOrder, handSorting, dragging, ranks, remove, exportFlow, named, permissions, empty: emptyInput }: Input) => {
  const { set, listTo, go, href } = useAppAddress()
  const resource = model.name
  const { orderBy } = address
  const titleField = recordTitleField(model, view)
  const target = (row: GridRow): DeleteTarget => ({
    key: row.id,
    title: String(typeof row[titleField] === 'object' ? (row[titleField] as { name?: unknown }).name : (row[titleField] ?? row.id)),
    etag: typeof row.etag === 'string' ? row.etag : undefined,
    snapshot: row,
  })
  const singular = view?.names?.singular ?? humanize(resource)
  const cellEditing = useListCellEditor(model, view, permissions)
  const { state: auth } = useAuth()
  // A named delete stands in for the row's own Delete
  const namedDelete = view?.actions.some((action) => action.run?.kind === 'delete') ?? false
  const seedRecord = useSeedRecord(model)
  const openRecord = (row: GridRow) => {
    seedRecord(displayRow(model, row).record)
    go({ kind: 'record', resource, key: recordKey(model, row) })
  }
  const deleteRows = async (rows: GridRow[]) => {
    const targets = rows.map(target)
    const left = await remove.startBulk(targets)
    return rows.filter((_, index) => left.includes(targets[index]!))
  }
  const recordLink = (row: GridRow) => ({ href: href({ kind: 'record', resource, key: recordKey(model, row) }), onFollow: () => openRecord(row) })

  const grid = rows.source ? (
    <DataGrid
      columns={columns}
      source={rows.source}
      sort={parseSort(orderBy)}
      onSortChange={(sort) => set({ orderBy: sortToOrderBy(sort) })}
      onOpenRow={openRecord}
      rowLink={recordLink}
      cellEditor={cellEditing.editor}
      rowPatches={cellEditing.patches}
      initialScrollIndex={scroll.initialIndex}
      onScrollIndex={scroll.remember}
      rowActions={[
        { label: text('openRecord', { singular }), onSelect: openRecord },
        ...named.rowActions,
        ...(can(permissions, 'delete') && !namedDelete ? [{ label: text('delete'), destructive: true, available: (row: GridRow) => rowAllows(row, 'delete'), onSelect: (row: GridRow) => void remove.start(target(row)) }] : []),
      ]}
      bulkActions={[
        ...(exportOffered(view) && exportsSelection(model) ? [{ label: (count: number) => text('exportCount', { count }), onRun: (rows: GridRow[]) => exportFlow.open(rows) }] : []),
        ...named.bulkActions,
        ...(can(permissions, 'delete') ? [{ label: (count: number) => text('deleteCount', { count }), destructive: true, onRun: (rows: GridRow[]) => deleteRows(rows) }] : []),
      ]}
      rowNumbers={false}
      pinKey={auth.kind === 'signed-in' ? pinnedStorageKey(auth.user.id, navItemId(resource, address.list)) : undefined}
      scroll="parent"
      className="flex-1"
    />
  ) : (
    <div aria-busy className="flex-1 rounded-lg border bg-surface" />
  )
  const cardsList = { ...rows, initialIndex: scroll.initialIndex, onScrollIndex: scroll.remember }
  // A list without rows says why, and offers to clear what narrows it or to create the first record
  const emptyState = listEmptyState({ plural: emptyInput.plural, search: emptyInput.search, filtered: emptyInput.filtered, scoped: emptyInput.scoped, canCreate: Boolean(emptyInput.create) })
  const empty = <ListEmpty state={emptyState} onClearSearch={emptyInput.clearSearch} onClearFilters={emptyInput.clearFilters} create={emptyInput.create} />
  const table = rows.source?.total === 0 && !rows.error ? empty : grid
  // A change of filter or sort starts the cards again at the top
  const cardsOf = (cards: Extract<ListDisplayModel, { kind: 'cards' }>) => <ListCards key={rows.key.join(' ')} model={model} view={view} display={cards} list={cardsList} empty={empty} />
  // Cards the page places by themselves draw the display shown when it is cards, so one tree's reads serve both
  const placedCards = display?.kind === 'cards' ? display : firstCardsDisplay(view)
  const rankList = <HandSortedList model={model} view={view} field={handOrder!} filter="" columns={listColumnNames(model, view)} sort={{ value: parseSort(orderBy), onChange: (sort) => set({ orderBy: sortToOrderBy(sort) }) }} />

  const drawDisplay = () => {
    if (dragging) return rankList
    if (!display) return table
    if (display.kind === 'cards') return cardsOf(display)
    if (display.kind === 'map') {
      return <MapDisplay model={model} view={view} display={display} filter={loadFilter} orderBy={orderBy} fields={loaded} at={address.map} onMove={(map) => set({ map })} flush />
    }
    if (display.kind === 'board') return <BoardDisplay model={model} view={view} display={display} fields={loaded} filter={loadFilter} orderBy={orderBy} />
    if (display.kind === 'calendar') return <CalendarDisplay model={model} view={view} display={display} fields={loaded} filter={loadFilter} at={address.calendar} linkTo={(calendar) => listTo({ calendar })} />
    if (display.kind === 'timeline') return <TimelineDisplay model={model} view={view} display={display} fields={loaded} filter={loadFilter} at={address.timeline} linkTo={(timeline) => listTo({ timeline })} />
    return <FrameListDisplay model={model} display={display} list={displayRows} />
  }
  const handSorted = (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground">{text('dragToSort')}</p>
      <HandSortedList model={model} view={view} field={handOrder!} filter="" columns={listColumnNames(model, view)} />
    </div>
  )
  // Reordering by hand shows the records in their order wherever the page places its records, a table or cards of their own too
  if (handSorting) return { display: handSorted, table: handSorted, cards: handSorted }
  return { display: drawDisplay(), table: ranks ? rankList : table, cards: placedCards && cardsOf(placedCards) }
}
