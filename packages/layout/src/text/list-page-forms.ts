import { blocks, escapeMarkdown, heading, labelled } from './markdown'
import { tableMarkdown } from './table-text'
import { screenWords, type ListScreenText, type ScreenWords } from './screen-text'
import type { TextForm } from './text-form'

// Text forms of a list page's blocks, from the list's state in the text's `screen`: its title and help, the filters,
// search and sort that narrow it, and its first records as a table with how many there are in all. The switch, the
// chart and the chips the filters already read as have no text of their own.

const ListHeader: TextForm = ({ options }) => {
  const list = options.screen?.list
  return list ? blocks([heading(1, escapeMarkdown(list.title)), list.help ? escapeMarkdown(list.help) : '']) : ''
}

const filterLines = (list: ListScreenText) => list.filters.map(({ label, value }) => labelled(escapeMarkdown(label), escapeMarkdown(value)))
const searchLine = (list: ListScreenText, words: ScreenWords) => (list.search ? labelled(escapeMarkdown(words.search), escapeMarkdown(list.search)) : '')
const sortLine = (list: ListScreenText, words: ScreenWords) => (list.sort ? labelled(escapeMarkdown(words.sortedBy), escapeMarkdown(list.sort)) : '')

// The filters, with the search and the sort unless the page places those by themselves, as the block draws them
const ListFilters: TextForm = ({ options }) => {
  const list = options.screen?.list
  if (!list) return ''
  const placed = options.placed ?? new Set<string>()
  const words = screenWords(options.screen)
  return blocks([...filterLines(list), placed.has('ListSearch') ? '' : searchLine(list, words), placed.has('SortMenu') ? '' : sortLine(list, words)], '\n')
}

// A search, sort or active filters the page places by themselves read as their own state; the filters read the chips
// already, so chips beside them say nothing more
const ListSearch: TextForm = ({ options }) => (options.screen?.list ? searchLine(options.screen.list, screenWords(options.screen)) : '')
const SortMenu: TextForm = ({ options }) => (options.screen?.list ? sortLine(options.screen.list, screenWords(options.screen)) : '')
const FilterChips: TextForm = ({ options }) => (options.screen?.list && !options.placed?.has('ListFilters') ? blocks(filterLines(options.screen.list), '\n') : '')

const records: TextForm = ({ options }) => {
  const list = options.screen?.list
  if (!list) return ''
  const words = screenWords(options.screen)
  const table = list.table.rows.length > 0 ? tableMarkdown(list.table) : escapeMarkdown(words.noRecords)
  const more = list.total !== undefined && list.total > list.table.rows.length ? escapeMarkdown(words.firstOf(list.table.rows.length, list.total)) : ''
  return blocks([table, more])
}

const none: TextForm = () => ''

export const listPageForms: Record<string, TextForm> = {
  ListHeader,
  ListFilters,
  ListDisplay: records,
  ListTable: records,
  ListCards: records,
  ListSearch,
  SortMenu,
  FilterChips,
  DisplaySwitch: none,
  ListChart: none,
}
