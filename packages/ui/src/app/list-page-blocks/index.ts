import { ListDisplayBlock } from './list-display-block'
import { ListFiltersBlock } from './list-filters-block'
import { ListHeaderBlock } from './list-header-block'
import { ListPageBlock } from './list-page-block'
import { DisplaySwitchBlock, FilterChipsBlock, ListCardsBlock, ListChartBlock, ListSearchBlock, ListTableBlock, SortMenuBlock } from './list-parts-blocks'

/** The list page's blocks by their type, which draw from the list page around them. */
export const listPageBlocks = {
  ListPage: ListPageBlock,
  ListHeader: ListHeaderBlock,
  ListSearch: ListSearchBlock,
  ListFilters: ListFiltersBlock,
  FilterChips: FilterChipsBlock,
  SortMenu: SortMenuBlock,
  DisplaySwitch: DisplaySwitchBlock,
  ListChart: ListChartBlock,
  ListDisplay: ListDisplayBlock,
  ListTable: ListTableBlock,
  ListCards: ListCardsBlock,
}

/** The list page's blocks that put their classes on an element of their own. */
export const listPageBlocksWithClasses = ['ListPage']
