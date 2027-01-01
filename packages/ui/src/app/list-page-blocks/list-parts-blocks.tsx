import { ErrorBanner } from '../error-banner'
import type { BlockProps } from '../pages/blocks/block-props'
import { text } from '../list-messages'
import { useListPage } from './list-page-context'

// The list page's smaller blocks, each one part of the page drawn where the tree places it. The sort, the search and
// the chips make way while the records are sorted by hand, as the filters do.

/** The search box, when the resource is searchable. */
export const ListSearchBlock = (_: BlockProps) => {
  const { search, handSorting } = useListPage()
  return handSorting ? null : search
}

/** The active filters as removable chips. */
export const FilterChipsBlock = (_: BlockProps) => {
  const { chips, handSorting } = useListPage()
  return handSorting ? null : chips
}

/** The sort of the display shown, when it has one. */
export const SortMenuBlock = (_: BlockProps) => {
  const { sort, handSorting } = useListPage()
  return handSorting ? null : sort.menu
}

/** The choice between the table and the view's displays, a menu on a phone. */
export const DisplaySwitchBlock = (_: BlockProps) => {
  const { displaySwitch, desktop } = useListPage()
  return displaySwitch({ menu: !desktop })
}

/** The view's chart, nothing without one. */
export const ListChartBlock = (_: BlockProps) => useListPage().chart

/** The list's table, whichever display the address picks. */
export const ListTableBlock = (_: BlockProps) => {
  const { table, rowsProblem } = useListPage()
  return (
    <>
      {rowsProblem && <ErrorBanner title={text('couldNotLoadRows')} error={rowsProblem} />}
      {table}
    </>
  )
}

/** The view's first cards display, nothing without one. */
export const ListCardsBlock = (_: BlockProps) => useListPage().cards
