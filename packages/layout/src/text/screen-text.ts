import type { LayoutItemModel } from '@protobase/schema'
import type { TableText } from './table-text'

// What a list page's or a record page's blocks read as text: the page's state, which whoever renders the text loaded,
// such as the MCP `page_text` tool, as the caller sees it.

/** A label and the value it reads with, both as text. */
export type LabelledText = { label: string; value: string }

/** A list page's state as its blocks read it as text. */
export type ListScreenText = {
  title: string
  help?: string
  /** The active filters, each under its label. */
  filters: LabelledText[]
  /** What the list is searched for, when it is. */
  search?: string
  /** The sort, such as "Title, descending". */
  sort?: string
  /** The list's first records, as its table shows them. */
  table: TableText
  /** How many records match in all, when more than the table holds. */
  total?: number
}

/** A record page's state as its blocks read it as text. */
export type RecordScreenText = {
  title: string
  /** The record's items, the view's layout, as the caller sees them. */
  items: LayoutItemModel[]
  /** The first records of a related item of `items`, which the caller read; one without them reads as its heading. */
  related: (item: Extract<LayoutItemModel, { kind: 'related' }>) => TableText | undefined
  /** The record's changes, newest first, each one line, when the record keeps them. */
  history?: string[]
  /** The record's comments, oldest first, each one line, when it takes them. */
  comments?: string[]
  /** The labels of the record's actions the caller may use. */
  actions: string[]
  /** When the record was created and last changed. */
  timestamps: LabelledText[]
}

/** The words a list page's and a record page's blocks read with, in the reader's language. */
export type ScreenWords = {
  search: string
  sortedBy: string
  noRecords: string
  /** Under a list's table when it holds only its first records. */
  firstOf: (shown: number, total: number) => string
  nothingHere: string
  noChanges: string
  noComments: string
  summary: string
  actions: string
}

/** The words in English, which a screen without its own reads with. */
export const englishScreenWords: ScreenWords = {
  search: 'Search',
  sortedBy: 'Sorted by',
  noRecords: 'No records.',
  firstOf: (shown, total) => `The first ${shown} of ${total}.`,
  nothingHere: 'Nothing here yet.',
  noChanges: 'No changes yet.',
  noComments: 'No comments yet.',
  summary: 'Summary',
  actions: 'Actions',
}

/** The state of the page a tree draws, for the text forms of its blocks; `words` in the reader's language, English when omitted. */
export type ScreenText = { list?: ListScreenText; record?: RecordScreenText; words?: ScreenWords }

/** The words a screen's blocks read with. */
export const screenWords = (screen: ScreenText | undefined) => screen?.words ?? englishScreenWords
