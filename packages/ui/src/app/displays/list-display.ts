import type { ListDisplayRow } from './list-displays'

/** The rows a list display draws: the list page loads them through the list API, with its filter, search and order. */
export type ListDisplay = {
  resource: string
  rows: ListDisplayRow[]
  /** How many records match, as the server counts them. */
  total: number
  loading: boolean
  error: Error | null
  /** Whether more rows can be loaded with `loadMore`. */
  more: boolean
  loadMore: () => void
}
