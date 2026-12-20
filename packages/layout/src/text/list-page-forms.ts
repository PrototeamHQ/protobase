import { blocks, escapeMarkdown, heading, labelled } from './markdown'
import { tableMarkdown } from './table-text'
import type { TextForm } from './text-form'

// Text forms of a list page's blocks, from the list's state in the text's `screen`: its title and help, the filters,
// search and sort that narrow it, and its first records as a table with how many there are in all. The switch, the
// chart and the chips the filters already read as have no text of their own.

const ListHeader: TextForm = ({ options }) => {
  const list = options.screen?.list
  return list ? blocks([heading(1, escapeMarkdown(list.title)), list.help ? escapeMarkdown(list.help) : '']) : ''
}

const ListFilters: TextForm = ({ options }) => {
  const list = options.screen?.list
  if (!list) return ''
  const filters = list.filters.map(({ label, value }) => labelled(escapeMarkdown(label), value))
  return blocks([...filters, list.search ? labelled('Search', escapeMarkdown(list.search)) : '', list.sort ? labelled('Sorted by', escapeMarkdown(list.sort)) : ''], '\n')
}

const records: TextForm = ({ options }) => {
  const list = options.screen?.list
  if (!list) return ''
  const table = list.table.rows.length > 0 ? tableMarkdown(list.table) : 'No records.'
  const more = list.total !== undefined && list.total > list.table.rows.length ? `The first ${list.table.rows.length} of ${list.total}.` : ''
  return blocks([table, more])
}

const none: TextForm = () => ''

export const listPageForms: Record<string, TextForm> = {
  ListHeader,
  ListFilters,
  ListDisplay: records,
  ListTable: records,
  ListCards: records,
  ListSearch: none,
  SortMenu: none,
  FilterChips: none,
  DisplaySwitch: none,
  ListChart: none,
}
