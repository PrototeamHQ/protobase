import type { AppAddress, FieldFormat } from '@protobase/schema'
import { blocks, escapeMarkdown, fenced, unescapeMarkdown, heading, image, labelled, link, strong, valueText } from './markdown'
import { addressHref, recordValue } from './record-value'
import { fieldValueText } from './field-value-text'
import type { TextContext, TextForm, TextOptions } from './text-form'
import type { ActionDisable } from '../action-disable'
import { disabledReasons } from './action-disabled'

// Text forms of the blocks that show one thing: a line of text, a link, a value, a button.

const textOf = (value: unknown) => (typeof value === 'string' ? escapeMarkdown(value) : '')

const headingLevels: Record<string, number> = { h1: 1, h2: 2, h3: 3, h4: 4 }

// A field of the record around it, under its label, as its view's format shows it unless `format` says otherwise; only
// its label when the text has no record
const fieldText = (name: string, label: string, options: TextOptions, format?: FieldFormat) => {
  if (!options.record) return strong(label)
  const value = recordValue(options.record, name)
  if (value === undefined) return ''
  const labels = { ...options.fields?.[name], ...(format && { format }) }
  // An icon shows only while true, so a field that is not reads as nothing, its label too
  if (labels.format === 'icon' && value !== true) return ''
  return labelled(label, fieldValueText(value, labels, options.locale))
}

const fieldLabel = (name: string, options: TextOptions) => escapeMarkdown(options.fields?.[name]?.label ?? name)

const Field: TextForm = ({ node, options }) => {
  const { source: name, label, format } = node.props as { source: string; label?: string | false; format?: FieldFormat }
  if (label === false) return options.record ? fieldText(name, '', options, format) : ''
  return fieldText(name, typeof label === 'string' ? escapeMarkdown(label) : fieldLabel(name, options), options, format)
}

const statValue = ({ node, options }: TextContext) => {
  const { label, value, resource, filter, field } = node.props
  const shown = textOf(label)
  if (typeof value === 'string' || typeof value === 'number') return labelled(shown, valueText(value))
  if (typeof field === 'string') return fieldText(field, shown, options)
  if (typeof resource === 'string') return strong(link(shown, addressHref({ kind: 'list', resource, ...(typeof filter === 'string' && { filter }) }, options)))
  return strong(shown)
}

const Stat: TextForm = (context) => blocks([statValue(context), textOf(context.node.props.description)])

// A number as it is, or a field of the record around it
const amount = (value: unknown, options: TextOptions) => {
  if (typeof value === 'number') return value
  if (typeof value !== 'string' || !options.record) return
  const read = recordValue(options.record, value)
  return typeof read === 'number' ? read : undefined
}

// How far a value is towards its max, as a whole share of a hundred, kept from 0 to 100
export const percentOf = (value: number, max: number) => (max > 0 ? Math.round(Math.min(1, Math.max(0, value / max)) * 100) : 0)

const Progress: TextForm = ({ node, options }) => {
  const value = amount(node.props.value, options)
  const max = node.props.max === undefined ? 100 : amount(node.props.max, options)
  // The text form has no screen reader's name apart from its text: the bar's own name when it shows no label
  const label = textOf(node.props.label ?? node.props.barLabel)
  if (value === undefined || max === undefined) return labelled(label, '')
  return labelled(label, node.props.show === 'percent' ? `${percentOf(value, max)}%` : `${value} / ${max}`)
}

const Text: TextForm = ({ node, children }) => {
  const level = headingLevels[String(node.props.as)]
  const line = blocks(children)
  if (node.props.as === 'strong') return strong(line)
  if (node.props.as === 'em') return line === '' ? '' : `*${line}*`
  // Preformatted text keeps its lines, as a fenced block
  if (node.props.as === 'pre') return line === '' ? '' : fenced(unescapeMarkdown(line))
  return level === undefined ? line : heading(level, line)
}

const Link: TextForm = ({ node, children, options }) => {
  const { href, to } = node.props
  const target = typeof href === 'string' ? href : to ? addressHref(to as AppAddress, options) : undefined
  const shown = blocks(children)
  return target === undefined ? shown : link(shown, target)
}

const Image: TextForm = ({ node }) => {
  const { src, alt } = node.props
  return typeof src === 'string' ? image(textOf(alt), src) : textOf(alt)
}

// The picture, then what its pins ask or show, in order
const ImageOverlay: TextForm = (context) => blocks([Image(context), ...context.children])

// Its label alone, in a list too: the text cannot tell which records of the list the action applies to, so it counts
// none. Where its block's `disable` holds it back, as the button shows, it reads as disabled with why
const Action: TextForm = ({ node, options, around }) => {
  const label = textOf(String(node.props.label ?? node.props.name))
  const reasons = disabledReasons(node.props.disable as ActionDisable[] | undefined, node.props.all === true, options.record, around, options.reader)
  return reasons.length === 0 ? label : `${label} (disabled: ${escapeMarkdown(reasons.join(' '))})`
}

const ModalForm: TextForm = ({ node }) => textOf(node.props.label)

const Composer: TextForm = ({ node }) => textOf(node.props.placeholder)

// An email's own blocks: its root as what it holds, a button as its label and address, and a rule
const Email: TextForm = ({ children }) => blocks(children)

const Button: TextForm = ({ node, children }) => {
  const label = blocks(children)
  return typeof node.props.href === 'string' ? link(label, node.props.href) : label
}

const Divider: TextForm = () => '---'

export const contentForms: Record<string, TextForm> = { Field, Stat, Progress, Text, Link, Image, ImageOverlay, Action, ModalForm, Composer, Email, Button, Divider }
