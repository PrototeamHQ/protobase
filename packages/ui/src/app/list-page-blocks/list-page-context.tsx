import { createContext, useContext, type ReactNode } from 'react'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import type { ListAction } from '../list-action-button'
import type { FilterPanelProps, FilterState } from '../../filter-panel'

/**
 * A list page's state, as its root (`ListPage`) holds it for the blocks of its tree: what the address and the view
 * say, the list's rows, and the parts of the page that more than one block draws. Each block draws its part from it.
 */
export type ListPageValue = {
  model: ResourceModel
  view: ViewModel | undefined
  /** The block types the page's tree places, so a block leaves out what the page places on its own. */
  placed: ReadonlySet<string>
  desktop: boolean
  /** Whether the records show in their hand order to be dragged, which the filters, the chart and the displays make way for. */
  handSorting: boolean
  /** The dialogs of the page's actions, drawn by the root. */
  dialogs: ReactNode
  heading: { title: string; subtitle?: string }
  /** The switch between the table and the view's displays, as buttons or a `menu`, whose button `touch` fits into a phone's row of buttons. */
  displaySwitch: (look: { menu: boolean; touch?: boolean }) => ReactNode
  /** The header's actions the caller may use, before `create`, which adds a record. */
  actions: ListAction[]
  create?: ListAction
  /** Whether the header draws the Filters button, as it does where a phone's top bar shows the title in its place. */
  filtersInHeader: boolean
  /** Why the filter in the address cannot be read, when it cannot. */
  filterProblem?: Error
  /** Why the rows did not load, when they did not. */
  rowsProblem?: Error
  /** Whether the address picks the table, rather than one of the view's displays. */
  tableShown: boolean
  /** The filters as `FilterPanel` takes them, with the address's layout: a bar, or a side panel. */
  filters: Pick<FilterPanelProps, 'config' | 'layout'> & { value: FilterState; onChange: (next: FilterState) => void }
  /** How many filters are active. */
  activeCount: number
  search: ReactNode
  /** The sort, as a desktop draws it, and as a phone's filters sheet does. */
  sort: { menu: ReactNode; sheet: ReactNode }
  chips: ReactNode
  chart: ReactNode
  /** The display the address picks, or the records in their hand order. */
  display: ReactNode
  table: ReactNode
  /** The view's first cards display, when it has one. */
  cards: ReactNode
  /** Whether the display scrolls with the page, as all but the map do. */
  pageScroll: boolean
}

const ListPageContext = createContext<ListPageValue | undefined>(undefined)

/** Puts a list page's state around the blocks of its tree. */
export const ListPageScope = ListPageContext.Provider

/** The list page around a list page's block. The server places them only inside one, so outside one it throws. */
export const useListPage = () => {
  const value = useContext(ListPageContext)
  if (!value) throw new Error("A list page's block draws only inside a ListPage")
  return value
}
