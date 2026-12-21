import type { ReaderValues, ResourceModel } from '@protobase/schema'
import type { LayoutNode } from '../node'
import type { ReaderTexts } from '../translations'
import { blocks } from './markdown'
import type { ScreenText } from './screen-text'
import type { TableText } from './table-text'
import type { TextFieldLabels } from './field-labels'

export type { TextFieldLabels }

export type TextOptions = {
  /** Text forms by block type, over the built-in ones: a custom component's, or a built-in block's used, wrapped or replaced. */
  forms?: Record<string, TextForm>
  /** The record around the tree, whose values fields, stats, progress bars, conditions and addresses read. */
  record?: Record<string, unknown>
  /** The record's fields by path (`plan.name`); a field without a label reads under its path. */
  fields?: Record<string, TextFieldLabels>
  /**
   * What a `Table` or a `Timeline` shows, which the caller loaded, so it reads as a Markdown table, a timeline's a row per
   * segment; one without it reads as its heading. `at` is the element's place in the tree, the JSON Pointer the read plan names its block by; `record` the
   * record around it, and `around` the records of the list around it, which a table without `resource` shows.
   */
  tables?: (node: LayoutNode, at: string, record: Record<string, unknown> | undefined, around: unknown[] | undefined) => TableText | undefined
  /**
   * The records a `RelatedList`, `LinkedRecords` or `LinkedRecord` holds for `record`, the record around
   * it, a `RecordCard`'s record, a `CardRow`'s records, or the row a block's `select` chose, which the caller read; such
   * a block reads as a link to its records without them. `at` is the element's place in the tree, as for `tables`.
   */
  records?: (node: LayoutNode, record: Record<string, unknown> | undefined, at: string) => unknown[] | undefined
  /** The app's resources by name, in which a custom component's text form finds its records' keys. */
  models?: Record<string, ResourceModel>
  /** Per resource, its fields' labels and value labels, which a custom component's text form reads its records' values with. */
  labels?: Record<string, Record<string, TextFieldLabels>>
  /**
   * The rows of the read the page's plan names `id`, a block's place in the tree with `#<part>` for its other reads
   * (`/children/0#edges`), for `record`, the record around it, which the caller read; a custom component's text form
   * reads its own records with it.
   */
  planned?: (id: string, record: Record<string, unknown> | undefined) => Record<string, unknown>[] | undefined
  /**
   * The page's parameters as its address gives them, such as `{ window: '30d' }`, which `@params` and its
   * `SelectInput`s read; a block's `select` children read the row `records` gives for that block.
   */
  params?: Readonly<Record<string, string>>
  /** The app's texts in the reader's language, which its `<Trans>` elements read; each reads as its key without them. */
  texts?: ReaderTexts
  /** The reader's locale, such as `nl-NL`, in which field components without `locales` format numbers and dates; the runtime's default when omitted. */
  locale?: string
  /** What the app's paths start with, such as `https://example.com/admin`; none when omitted. */
  basePath?: string
  /** What the session says of the person reading, which a condition's `@user.<name>` reads; a condition that names one reads as holding without it. */
  reader?: ReaderValues
  /** The state of the list page or record page the tree draws, which their blocks read as; they read as nothing without it. */
  screen?: ScreenText
  /** The built-in block types the whole tree holds, which `renderText` fills, so a block reads what another part of the page places by itself. */
  placed?: ReadonlySet<string>
  /** Renders another tree as text with these options, which `renderText` fills, such as a record item's blocks. */
  render?: (tree: LayoutNode, options: TextOptions) => string
}

/** What a block's text form gets: its element, and the text of what it holds, already rendered. */
export type TextContext = {
  node: LayoutNode
  /** The element's place in the tree, the JSON Pointer the read plan names its block by, such as `/children/0`. */
  at: string
  /** The records of the list around it, when the text has them, which a `Table` without `resource` shows. */
  around?: unknown[]
  /**
   * The text of each child, in order. A run of text and links, as they read in one line, is one part, so joining the
   * parts with a separator never splits a sentence.
   */
  children: string[]
  /** The text of each element prop (`actions={...}`) by name, one part per element. */
  slots: Record<string, string[]>
  /** The text of a custom component's fallback, one part per child; absent when it declares none. */
  fallback?: string[]
  /** The options the tree renders with, and the record its scope has, if any. */
  options: TextOptions
}

/** A block's text form: Markdown for its element, from what it holds. */
export type TextForm = (context: TextContext) => string

/** The default text form: the children's text in order, a blank line between parts. Every container uses it as is. */
export const childrenText: TextForm = ({ children }) => blocks(children)
