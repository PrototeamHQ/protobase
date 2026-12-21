import { ListChart, ListDisplay, ListFilters, ListHeader, ListPage } from './list-page-blocks'
import type { LayoutNode } from './node'

/**
 * A list page as Protobase draws it by default: the header, the chart, the filters and the display, one under another.
 * Each block draws what the view declares and nothing where it declares nothing, so one tree serves every view. The
 * server serves it in `/meta` for a view without a list page of its own, and an app starts from it to write one.
 */
export const defaultListPage = (): LayoutNode => ListPage({ children: [ListHeader({}), ListChart({}), ListFilters({}), ListDisplay({})] })
