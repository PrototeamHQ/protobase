import type { AppAddress } from '@protobase/schema'
import { headed } from './headed'
import { blocks, escapeMarkdown, heading, link, list, strong, valueText } from './markdown'
import { addressHref, recordValue } from './record-value'
import type { TextForm } from './text-form'

// A focus page reads as its surface and its parts in order: a panel as a section of its own, open or not, since a text
// shows everything at once; a notice as a quote. The bar's actions are the record's, which the text reads elsewhere.

const textOf = (value: unknown) => (typeof value === 'string' ? escapeMarkdown(value) : '')

const FocusPage: TextForm = (context) => headed(context, 1, textOf(context.node.props.label), context.children)

const FocusNotice: TextForm = ({ children, slots }) => {
  const body = blocks([...children, ...(slots.actions ?? [])], ' ')
  return body === '' ? '' : `> ${body.replace(/\n/g, '\n> ')}`
}

const FocusPanel: TextForm = ({ node, children }) => blocks([heading(2, textOf(node.props.title)), ...children])

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// Each record a link to where picking it goes, with its detail; the search box's name alone without the records
const SearchPicker: TextForm = ({ node, options, at }) => {
  const { resource, label, detail, to, search } = node.props
  const rows = options.records?.(node, options.record, at)?.filter(isRecord)
  if (!rows) return strong(textOf(search ?? 'Search'))
  const keyOf = (row: Record<string, unknown>) => options.models?.[String(resource)]?.primaryKey.map((name) => row[name]).join(',') ?? ''
  const target = (row: Record<string, unknown>): AppAddress => (to as AppAddress | undefined) ?? { kind: 'record', resource: String(resource), key: keyOf(row) }
  const item = (row: Record<string, unknown>) => {
    const name = link(escapeMarkdown(valueText(recordValue(row, String(label)))), addressHref(target(row), { ...options, record: row }))
    return typeof detail === 'string' ? `${name}: ${escapeMarkdown(valueText(recordValue(row, detail)))}` : name
  }
  return list(rows.map(item))
}

export const focusForms: Record<string, TextForm> = {
  FocusPage,
  FocusSlot: ({ children }) => blocks(children),
  // The bar's actions are the record's own, which the record's text lists with its actions
  FocusActions: () => '',
  FocusNotice,
  FocusPanel,
  SearchPicker,
  InPlaceForm: ({ node }) => textOf(node.props.submit),
}
