import type { LayoutItemModel } from '@protobase/schema'
import { blocks, escapeMarkdown, heading, labelled, list, valueText } from './markdown'
import { recordValue } from './record-value'
import { screenWords, type RecordScreenText } from './screen-text'
import { tableMarkdown } from './table-text'
import type { LayoutNode } from '../node'
import type { TextForm, TextOptions } from './text-form'

// Text forms of a record page's blocks, from the record and the page's state in the text's `screen`: the title, the
// main column's items as headed parts (a section's fields as `**Label**: value` lines, a related item as a table of its
// first records, the history and the comments as lists), the Summary, the timestamps and the actions. The notices,
// Save and the records pointing at this one have no text of their own.

const fieldLines = (fields: readonly string[], options: TextOptions) =>
  fields.map((name) => labelled(escapeMarkdown(options.fields?.[name]?.label ?? name), valueText(options.record ? recordValue(options.record, name) : undefined, options.fields?.[name]?.valueLabels))).join('\n')

// One item of the main column, its heading at `level`; the sidebar's fields and maps read in the Summary
const itemText = (item: LayoutItemModel, screen: RecordScreenText, options: TextOptions, level: number): string => {
  const title = 'title' in item && typeof item.title === 'string' ? escapeMarkdown(item.title) : ''
  const words = screenWords(options.screen)
  const inner = (items: readonly LayoutItemModel[]) => blocks(items.map((each) => itemText(each, screen, options, level + 1)))
  switch (item.kind) {
    case 'section':
      return blocks([heading(level, title), fieldLines(item.fields, options)])
    case 'group':
    case 'tab':
      return blocks([heading(level, title), inner(item.items)])
    case 'related': {
      const table = screen.related(item)
      return blocks([heading(level, title), table ? (table.rows.length > 0 ? tableMarkdown(table) : escapeMarkdown(item.empty ?? words.nothingHere)) : ''])
    }
    case 'history':
      return screen.history ? blocks([heading(level, title), screen.history.length > 0 ? list(screen.history) : escapeMarkdown(words.noChanges)]) : ''
    case 'comments':
      return screen.comments ? blocks([heading(level, title), screen.comments.length > 0 ? list(screen.comments) : escapeMarkdown(words.noComments)]) : ''
    case 'sidebar':
      return ''
    // A component reads as what a client without it shows, its fallback
    case 'custom':
      return item.sidebar ? '' : blocks([heading(level, title), inner(item.fallback ?? [])])
    case 'map':
      return item.sidebar ? '' : heading(level, title)
    // Blocks of the record read as their own text, in the record; their reads are their own plan's, not the page's
    case 'blocks': {
      const { planned: _, placed: __, render, ...rest } = options
      return render ? render(item.tree as LayoutNode, rest) : ''
    }
    default:
      return heading(level, title)
  }
}

const RecordTitle: TextForm = ({ options }) => (options.screen?.record ? heading(1, escapeMarkdown(options.screen.record.title)) : '')

const RecordMain: TextForm = ({ options }) => {
  const screen = options.screen?.record
  return screen ? blocks(screen.items.map((item) => itemText(item, screen, options, 2))) : ''
}

const RecordSummary: TextForm = ({ options }) => {
  const fields = (options.screen?.record?.items ?? []).flatMap((item) => (item.kind === 'sidebar' ? item.fields : []))
  return fields.length > 0 ? blocks([heading(2, escapeMarkdown(screenWords(options.screen).summary)), fieldLines(fields, options)]) : ''
}

const Timestamps: TextForm = ({ options }) => (options.screen?.record?.timestamps ?? []).map(({ label, value }) => labelled(escapeMarkdown(label), escapeMarkdown(value))).join('\n')

const RecordActions: TextForm = ({ options }) => {
  const actions = options.screen?.record?.actions ?? []
  return actions.length > 0 ? labelled(escapeMarkdown(screenWords(options.screen).actions), actions.map(escapeMarkdown).join(', ')) : ''
}

const none: TextForm = () => ''

export const recordPageForms: Record<string, TextForm> = {
  RecordTitle,
  RecordMain,
  RecordSummary,
  Timestamps,
  RecordActions,
  RecordNotices: none,
  SaveControls: none,
  IncomingRecords: none,
}
