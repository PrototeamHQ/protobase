import { ArrowRight } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import type { AppAddress, ResourceModel, RowButtonModel, ViewModel } from '@protobase/schema'
import { encodeKey } from '@protobase/schema/internal'
import { DataGrid, type ColumnSpec, type GridRow } from '../../data-grid'
import { useIsDesktop, useIsXs } from '../../lib/use-media-query'
import { recordKey } from '../../live/model-helpers'
import { humanize } from '../../live/naming'
import type { RouteTarget } from '../../primitives/route-link'
import { Skeleton } from '../../primitives/skeleton'
import { CardsDisplay } from '../displays/cards-display'
import { CustomDisplay } from '../displays/custom-display'
import { FrameListDisplay } from '../displays/frame-list-display'
import { MapDisplay } from '../displays/map-display'
import { BoardDisplay, CalendarDisplay, TimelineDisplay } from '../displays/lazy-displays'
import { DisplaySwitch } from '../displays/display-controls'
import type { ListDisplay } from '../displays/display-context'
import { displayRow, shownDisplay } from '../displays/list-displays'
import { ErrorBanner } from '../error-banner'
import { useProjectUi } from '../pages/project-ui'
import { defaultOrderBy, parseSort, sortToOrderBy } from '../list-order'
import { useAdminMeta, usePermissions } from '../meta-gate'
import { can } from '../permissions'
import { withRowButton } from '../row-button/row-button-column'
import { AppLink, useAppAddress } from '../use-app-address'
import { viewAllAddress } from './embedded-display'
import { cutOffNote } from './cut-off-note'
import { embeddedFields } from './embedded-fields'
import { embeddedRowTargets } from './embedded-row-targets'
import { useListActions } from '../list-actions/use-list-actions'
import { useEmbeddedRows } from './use-embedded-rows'
import { useRowBatches } from '../../live/use-row-batches'
import { displayBatches } from '../displays/display-batches'
import { plannedEmbeddedRows, type PlannedList } from './planned-embedded-rows'
import { text } from './messages'
import { useTreeGrid, type TreeFieldNames } from './tree-grid'

export type EmbeddedListProps = {
  model: ResourceModel
  view: ViewModel | undefined
  filter: string
  /** The order to start in, the list's own when empty; the table's headers change it. */
  sort: string
  /** The table's columns, through relations too (`unit_id.property_id`); the list's columns by default. */
  columns?: string[]
  limit: number
  /** The display shown, from `useEmbeddedDisplay`. */
  display: string
  empty?: string
  /** The cards in one row that scrolls sideways on every screen, not only on a phone. */
  row?: boolean
  /**
   * Where "View all" leads instead of the same list: the list with this filter, opened from the saved search
   * `savedSearch`, under this label, calling `onOpen` first.
   */
  viewAll?: { filter: string; label: string; savedSearch?: string; onOpen?: () => void }
  /** Whether it ends with the link to the whole list. */
  link?: boolean
  /** The relation whose record a table row opens instead of its own, for rows that link this record to another; the row's menu then also opens or edits the row's own record. */
  opens?: string
  /** A button on each row of the table, as its last column or on a narrow screen under the first cell, to an address the row's fields name. */
  button?: RowButtonModel
  /** The table's rows can be selected, and the view's `bulk` actions run on the selected rows. */
  bulk?: boolean
  /** Picks the table's columns a phone shows; every column when omitted. */
  phoneColumns?: (specs: ColumnSpec[]) => ColumnSpec[]
  /** Where a table row leads instead of its record, by the row's key as text, such as the page with that row chosen; its menu still opens the record. */
  rowTo?: (key: string) => RouteTarget
  /** The key, as text, of the row the page shows the details of, which the table marks as chosen. */
  chosenKey?: string
  /** Its rows and total from the page's planned reads, drawn until a header sorts it another way, which it reads itself. */
  planned?: PlannedList
  /** The table nests each row under its parent row, by these fields; other displays show the rows as they are. */
  tree?: TreeFieldNames
}

/** The switch between the table and the view's displays, for an embedded list's heading; nothing with only a table. */
export const EmbeddedDisplaySwitch = ({ view, value, onChange }: { view: ViewModel | undefined; value: string; onChange: (display: string) => void }) => (
  <DisplaySwitch view={view} value={value} onChange={onChange} menu={!useIsDesktop()} />
)

const Loading = () => <div className="flex flex-col gap-2">{Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-4 w-full" />)}</div>

/**
 * The first `limit` records of a list, drawn by the list page's own table (sized to its rows) or display, and a link
 * to the whole list with the same filter, order and display, beside a note such as "The first 10 of 37." when there are
 * more. On a phone a cards display is one row that scrolls sideways.
 */
export const EmbeddedList = ({ model, view, filter, sort, columns, limit, display, empty, row = false, viewAll, link = true, opens, button, bulk = false, phoneColumns, rowTo, chosenKey, planned, tree }: EmbeddedListProps) => {
  const { resources, views } = useAdminMeta()
  const canUpdate = can(usePermissions(model.name), 'update')
  const { fields: fieldTypes } = useProjectUi()
  const { go, href } = useAppAddress()
  const xs = useIsXs()
  const narrow = !useIsDesktop()
  const initialOrder = sort || defaultOrderBy(model, view)
  const [orderBy, setOrderBy] = useState(initialOrder)
  const { specs, fields, read } = useMemo(
    () => embeddedFields({ model, view, resources, views, fieldTypes, columns, button, opens, bulk, phoneColumns, xs, tree }),
    [model, view, resources, views, fieldTypes, columns?.join(','), button, opens, bulk, phoneColumns, xs, tree],
  )
  const buttoned = useMemo(() => (button ? withRowButton(specs, model, view, button, resources, narrow) : specs), [specs, model, view, button, resources, narrow])
  const fromPlan = planned !== undefined && orderBy === initialOrder
  const own = useEmbeddedRows({ model, filter, orderBy, limit, fields, read }, !fromPlan)
  const plannedRows = useMemo(() => planned && plannedEmbeddedRows(resources, model, fields, planned), [planned, resources, model, fields])
  const rows = fromPlan ? plannedRows! : own
  const named = useListActions(model)
  const shown = shownDisplay(view, display)
  // The cards read their lists and counts once for the rows shown
  const batches = useMemo(() => displayBatches(model, view, shown, resources), [model, view, shown, resources])
  const batchedRows = useRowBatches({ resources, views, model, batches, rows: rows.data?.rows })
  const nested = useTreeGrid(rows.data?.rows, buttoned, shown ? undefined : tree, xs)
  const loaded = nested.rows
  const gridColumns = nested.columns
  const source = useMemo(() => loaded && { total: loaded.length, rowAt: (index: number) => loaded[index]! }, [loaded])

  const plural = view?.names?.plural ?? humanize(model.name)
  const allLink = link && (
    <AppLink
      to={viewAllAddress(model, view, xs, viewAll ? { filter: viewAll.filter, orderBy: defaultOrderBy(model, view), display, savedSearch: viewAll.savedSearch } : { filter, orderBy, display })}
      onClick={viewAll?.onOpen}
      className="flex items-center gap-1 self-end font-medium text-primary-text hover:underline"
    >
      {viewAll ? viewAll.label : <>{text('viewAll')} <span className="sr-only">{plural.toLowerCase()}</span></>}
      <ArrowRight className="size-3.5" aria-hidden />
    </AppLink>
  )

  // The open dialog stays while a refetch loads, fails or leaves no rows, so cancelling it still clears it
  const withPrompt = (body: ReactNode) => <>{body}{named.prompt}</>
  if (rows.isPending) return withPrompt(<Loading />)
  if (rows.error) return withPrompt(<ErrorBanner title={text('couldNotLoad')} error={rows.error} />)
  // A link of its own still leads somewhere when nothing here matches
  const data = rows.data
  if (!data || !source || source.total === 0) {
    const nothing = <p className="text-muted-foreground">{empty ?? text('nothingYet')}</p>
    return withPrompt(viewAll && link ? <div className="flex flex-col gap-3">{nothing}{allLink}</div> : nothing)
  }

  const list: ListDisplay = {
    resource: model.name,
    rows: (batchedRows ?? data.rows).map((row) => displayRow(model, row)),
    total: data.total,
    loading: false,
    error: null,
    more: false,
    loadMore: () => undefined,
  }
  const targets = embeddedRowTargets({ model, view, opens, resources, views, canUpdate })
  const linkTo = (to: AppAddress): RouteTarget => ({ href: href(to), onFollow: () => go(to) })
  const keyOf = (row: GridRow) => encodeKey(recordKey(model, row))
  const rowTarget = (row: GridRow) => (rowTo ? rowTo(keyOf(row)) : linkTo(targets.address(row)))
  const chosenRow = chosenKey === undefined ? undefined : data.rows.find((row) => keyOf(row) === chosenKey)?.id
  const note = cutOffNote(data.rows.length, data.total, data.estimated)
  return (
    <div className="flex flex-col gap-3">
      {!shown ? (
        <DataGrid
          fit
          columns={gridColumns}
          source={source}
          latencyMs={0}
          sort={parseSort(orderBy)}
          onSortChange={(next) => setOrderBy(sortToOrderBy(next))}
          onOpenRow={(row) => rowTarget(row).onFollow?.()}
          rowLink={rowTarget}
          chosenRow={chosenRow}
          rowActions={targets.actions(linkTo)}
          rowNumbers={false}
          selectable={bulk}
          {...(bulk && { bulkActions: named.bulkActions })}
        />
      ) : shown.kind === 'cards' ? (
        <CardsDisplay model={model} view={view} display={shown} list={list} row={row || xs} footer={false} />
      ) : shown.kind === 'map' ? (
        <MapDisplay model={model} view={view} display={shown} filter={filter} orderBy={orderBy} fields={fields} footer={false} />
      ) : shown.kind === 'board' ? (
        <BoardDisplay model={model} view={view} display={shown} fields={fields} filter={filter} orderBy={orderBy} limit={limit} />
      ) : shown.kind === 'calendar' ? (
        <CalendarDisplay model={model} view={view} display={shown} fields={fields} filter={filter} />
      ) : shown.kind === 'timeline' ? (
        <TimelineDisplay model={model} view={view} display={shown} fields={fields} filter={filter} />
      ) : shown.kind === 'frame' ? (
        <FrameListDisplay model={model} display={shown} list={list} />
      ) : (
        <CustomDisplay display={shown} list={list} />
      )}
      {named.prompt}
      {note && link ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{note}</p>
          {allLink}
        </div>
      ) : (
        allLink
      )}
    </div>
  )
}
