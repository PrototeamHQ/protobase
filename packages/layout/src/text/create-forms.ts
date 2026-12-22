import { headed, titleOf } from './headed'
import { blocks, escapeMarkdown, heading, labelled, valueText } from './markdown'
import { sourceValue } from './field-forms'
import type { TextForm } from './text-form'
import { countedText } from '../counted-text'

// A create form reads as what it asks: each field as its label, with its value where the text has a record, as a record
// page's form being edited does; its steps in order, each under its label; a file or a site to connect as its label.

const shown = (value: unknown) => (typeof value === 'string' ? escapeMarkdown(value) : '')

const CreatePage: TextForm = (context) => headed(context, 1, titleOf(context), context.children)

const Section: TextForm = (context) => blocks([heading(2, titleOf(context)), shown(context.node.props.help), ...context.children])

const FieldInput: TextForm = ({ node, options }) => {
  const source = String(node.props.source)
  const label = typeof node.props.label === 'string' ? escapeMarkdown(node.props.label) : escapeMarkdown(options.fields?.[source]?.label ?? source)
  return labelled(label, options.record ? valueText(sourceValue(source, options), options.fields?.[source]?.valueLabels) : '')
}

// Each step reads under its label, in order, so a reader of the text sees the whole form
const Step: TextForm = (context) => headed(context, 2, shown(context.node.props.label), context.children)

const asked: TextForm = ({ node, children }) => blocks([labelled(shown(node.props.label), ''), shown(node.props.help), ...children])

// What the page shows once its records are made reads under its title, after what the form asks
const Created: TextForm = (context) => {
  const title = countedText(context.node.props.title as Parameters<typeof countedText>[0], 1)
  return headed(context, 2, title !== undefined ? escapeMarkdown(title) : 'Once created', context.children)
}

export const createForms: Record<string, TextForm> = { CreatePage, Section, FieldInput, EditField: FieldInput, Step, FileInput: asked, Connect: asked, CreateCount: asked, Created }
