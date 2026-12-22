import { fillText, valueText } from '@protobase/schema/internal'
import type { BannerProps } from '../banner'
import { stepState, type ProgressStepsProps } from '../progress-steps'
import { scopeValue } from '../scope-values'
import type { CodeBlockProps, CopyButtonProps } from '../copy-blocks'
import { sourceValue } from './field-forms'
import { blocks, code, escapeMarkdown, fenced, list, strong } from './markdown'
import type { TextForm } from './text-form'

// Text forms of the blocks that copy text, open a menu or show a banner: the text itself, which a reader copies from
// the text as it is, a menu as its label over its items, and a banner as a quote under its title.

const shownText = (value: unknown) => (value === undefined || value === null ? '' : String(value))

// The field in full in a fenced block, its fence longer than any run of backticks in it; `emptyText` when it is
// empty, and nothing when the text has no record to read it from
const CodeBlock: TextForm = ({ node, options }) => {
  const { source, emptyText } = node.props as CodeBlockProps
  if (!options.record) return ''
  const value = shownText(sourceValue(source, options))
  return value === '' ? escapeMarkdown(emptyText ?? '') : fenced(value.replace(/\n$/, ''))
}

// The value it copies as code, its slots filled from the record; a field's only where the text has the record, else its label
const CopyButton: TextForm = ({ node, options }) => {
  const { source, value, label } = node.props as unknown as CopyButtonProps
  const scope = { stack: options.record ? [{ record: options.record }] : [], ...(options.params && { params: options.params }) }
  const filled = value === undefined ? '' : fillText(value, (path) => valueText(scopeValue(scope, path)))
  const copied = source === undefined ? filled : options.record ? shownText(sourceValue(source, options)) : ''
  return copied === '' ? escapeMarkdown(typeof label === 'string' ? label : '') : code(copied)
}

const Menu: TextForm = ({ node, children }) => blocks([strong(escapeMarkdown(String(node.props.label))), list(children.filter((child) => child !== ''))])

// An address notice is a page's word to the person who just came back to it, which a text does not read
const Banner: TextForm = ({ node, children }) => {
  const { title, param } = node.props as BannerProps
  if (param !== undefined) return ''
  const text = blocks([strong(escapeMarkdown(typeof title === 'string' ? title : '')), ...children])
  return text.split('\n').map((line) => (line === '' ? '>' : `> ${line}`)).join('\n')
}

// A menu's divider parts its items on screen; the list in the text needs none
const MenuDivider: TextForm = () => ''

// A group of actions reads as what it holds
const ActionGroup: TextForm = ({ children }) => blocks(children)

// A list of steps reads as each step's label and how far it is, from the record around it
const ProgressSteps: TextForm = ({ node, options }) => {
  const { source, label = 'label', state = 'state' } = node.props as ProgressStepsProps
  const rows = options.record ? scopeValue({ stack: [{ record: options.record }] }, source) : undefined
  if (!Array.isArray(rows)) return ''
  return list(rows.map((row) => {
    const step = typeof row === 'object' && row !== null ? (row as Record<string, unknown>) : {}
    return `${escapeMarkdown(valueText(step[label]))} (${stepState(step[state])})`
  }))
}

export const contentBlockForms: Record<string, TextForm> = { CodeBlock, CopyButton, Menu, MenuDivider, Banner, ActionGroup, ProgressSteps }
