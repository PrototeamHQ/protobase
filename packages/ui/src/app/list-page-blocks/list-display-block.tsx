import { FilterPanel } from '../../filter-panel'
import { ErrorBanner } from '../error-banner'
import type { BlockProps } from '../pages/blocks/block-props'
import { text } from '../list-messages'
import { useListPage } from './list-page-context'

/**
 * The display the address picks, or the records in their hand order. With the filters as a side panel on a desktop,
 * and a `ListFilters` on the page, the panel stays in view beside it while the page scrolls.
 */
export const ListDisplayBlock = (_: BlockProps) => {
  const { desktop, handSorting, filters, placed, pageScroll, display, rowsProblem, tableShown } = useListPage()
  const problem = rowsProblem && tableShown && !handSorting && <ErrorBanner title={text('couldNotLoadRows')} error={rowsProblem} />
  if (!desktop || filters.layout !== 'panel' || handSorting || !placed.has('ListFilters')) {
    return (
      <>
        {problem}
        {display}
      </>
    )
  }
  return (
    <>
      {problem}
      <div className="flex min-h-0 flex-1 gap-4">
        {/* The same element either way, so that switching displays keeps the panel's state; it stays in view while the page scrolls */}
        <div className={pageScroll ? 'sticky top-[calc(var(--pb-sticky-top,0px)+1rem)] flex max-h-[calc(100dvh-var(--pb-sticky-top,0px)-var(--pb-sticky-bottom,0px)-2rem)] shrink-0 self-start' : 'flex shrink-0'}>
          <FilterPanel {...filters} layout="panel" />
        </div>
        {display}
      </div>
    </>
  )
}
