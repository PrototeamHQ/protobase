import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren } from './node'

// The blocks of a resource's list page (`/<resource>`). `ListPage` is its root: it holds the list's state, read from the
// address, and its rows, and draws only its children. Each other block draws one part of the page from that state and
// the view's config, so it draws the same wherever the tree places it, and adapts itself to a phone. None draws
// outside a list page.

/** The list page's root: the list's state and rows, its children drawn one under another. Without children it draws the default page. */
export type ListPageProps = Styled & { children?: LayoutChildren }

const block = <P>(name: string) => defineBlock<P & Styled>(name, false)

export const ListPage = defineBlock<ListPageProps>('ListPage', false)
/**
 * The page's title, the line under it, and the list's actions the caller may use, as the view declares them: the
 * display switch (unless the page places a `DisplaySwitch` of its own), Reorder, Save search, Import, Export and New.
 */
export const ListHeader = block<Record<string, never>>('ListHeader')
/** The search box, when the resource is searchable. `ListFilters` leaves it out when the page places one. */
export const ListSearch = block<Record<string, never>>('ListSearch')
/**
 * The view's filters: a bar on a desktop, with the sort before them and the search after unless the page places those
 * itself; with the filters as a side panel (`?layout=panel`), the sort and the search in a row, and the panel beside
 * the `ListDisplay`; a Filters button that opens them in a sheet on a phone, with the search and the active filters.
 */
export const ListFilters = block<Record<string, never>>('ListFilters')
/** The active filters as chips, each removable. `ListFilters` leaves them out on a phone when the page places them. */
export const FilterChips = block<Record<string, never>>('FilterChips')
/** The sort of the display shown, when it has one. `ListFilters` leaves it out when the page places one. */
export const SortMenu = block<Record<string, never>>('SortMenu')
/** The choice between the list's table and its displays, a menu on a phone. `ListHeader` leaves it out when the page places one. */
export const DisplaySwitch = block<Record<string, never>>('DisplaySwitch')
/** The view's chart over the records the list's filter finds, nothing without one. */
export const ListChart = block<Record<string, never>>('ListChart')
/** The display the address picks: the table, the cards, a board, a map, a calendar or a timeline, or the records in their hand order. */
export const ListDisplay = block<Record<string, never>>('ListDisplay')
/** The list's table, whichever display the address picks. */
export const ListTable = block<Record<string, never>>('ListTable')
/** The list's first cards display, whichever display the address picks; nothing when the view has none. */
export const ListCards = block<Record<string, never>>('ListCards')

/** Every block that draws only in a list page, its root included. */
export const listPageBlockTypes: ReadonlySet<string> = new Set(['ListPage', 'ListHeader', 'ListSearch', 'ListFilters', 'FilterChips', 'SortMenu', 'DisplaySwitch', 'ListChart', 'ListDisplay', 'ListTable', 'ListCards'])
