import { SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { FilterPanel, ToolbarRow } from '../../filter-panel'
import { Button } from '../../primitives/button'
import { Sheet } from '../../primitives/sheet'
import { ErrorBanner } from '../error-banner'
import type { BlockProps } from '../pages/blocks/block-props'
import { text } from '../list-messages'
import { useListPage } from './list-page-context'

/**
 * The view's filters, as the address lays them out: on a desktop a bar with the sort before them and the search after,
 * or, for a side panel, the sort and the search in a row, the panel itself beside the `ListDisplay`, or under the row on
 * a page without one; on a phone a
 * Filters button that opens them in a sheet, beside the search, with the active filters under it. Each of the sort, the
 * search and the chips is left out where the page places it itself.
 */
export const ListFiltersBlock = (_: BlockProps) => {
  const { desktop, handSorting, filters, placed, sort, search, chips, activeCount, filterProblem } = useListPage()
  const [sheetOpen, setSheetOpen] = useState(false)
  const problem = filterProblem && <ErrorBanner title={text('unreadableFilter')} error={filterProblem} />
  if (handSorting) return problem
  const ownSort = placed.has('SortMenu') ? undefined : sort.menu
  const ownSearch = placed.has('ListSearch') ? null : search
  const ownChips = !placed.has('FilterChips') && chips
  const drawn = desktop ? (
    filters.layout === 'bar' ? (
      <FilterPanel {...filters} layout="bar" leading={ownSort} trailing={ownSearch} />
    ) : placed.has('ListDisplay') ? (
      <ToolbarRow groups={[ownSort ? [ownSort] : []]} trailing={ownSearch} />
    ) : (
      // Without a ListDisplay, which holds the panel beside it, the panel draws here, under the row
      <div className="flex flex-col gap-3">
        <ToolbarRow groups={[ownSort ? [ownSort] : []]} trailing={ownSearch} />
        <FilterPanel {...filters} layout="panel" fullWidth />
      </div>
    )
  ) : (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Button className="min-h-11" onClick={() => setSheetOpen(true)} aria-haspopup="dialog">
          <SlidersHorizontal className="size-3.5" />
          {activeCount > 0 ? text('filtersCount', { count: activeCount }) : text('filters')}
        </Button>
        {ownSearch ?? <div className="min-w-0 flex-1">{ownChips}</div>}
      </div>
      {ownSearch && ownChips}
      <Sheet title={text('filters')} open={sheetOpen} onClose={() => setSheetOpen(false)}>
        <FilterPanel {...filters} layout="panel" fullWidth leading={placed.has('SortMenu') ? undefined : sort.sheet} />
      </Sheet>
    </div>
  )
  return (
    <>
      {problem}
      {drawn}
    </>
  )
}
