import { formChoices, type ChecklistProps, type ChoiceInputProps, type InputProps } from '../form-inputs'
import { headed, titleOf } from './headed'
import { blocks, escapeMarkdown, labelled, list, valueText } from './markdown'
import type { TextForm } from './text-form'

// A dialog reads as its title over what it asks: each input as its label and its default, a choice's by its name.
// Errors are those a form collects as someone answers it, which a text has none of.

const Dialog: TextForm = (context) => headed(context, 1, titleOf(context), context.children)

const shownDefault = (input: InputProps | ChoiceInputProps) => {
  const given = input.defaultValue
  if (given === undefined || String(given).includes('{{')) return ''
  const choice = 'choices' in input ? formChoices(input.choices).find((entry) => String(entry.id) === String(given)) : undefined
  return valueText(choice ? choice.name : given)
}

const asked: TextForm = ({ node }) => {
  const input = node.props as unknown as InputProps | ChoiceInputProps
  return labelled(typeof input.label === 'string' ? escapeMarkdown(input.label) : input.name, shownDefault(input))
}

// A checklist as its label over its boxes, each ticked as its default ticks it; one slot of choices reads as none
const Checklist: TextForm = ({ node }) => {
  const { label, name, choices, defaultValue } = node.props as unknown as ChecklistProps
  const ticked = new Set(Array.isArray(defaultValue) ? defaultValue.map(String) : [])
  const options = formChoices(choices)
  const covering = options.find((choice) => choice.coversAll)
  const ordered = covering ? [covering, ...options.filter((choice) => choice !== covering)] : options
  const covered = covering && ticked.has(String(covering.id))
  const boxes = ordered.map((choice) => `[${covered || ticked.has(String(choice.id)) ? 'x' : ' '}] ${escapeMarkdown(choice.name)}`)
  return blocks([escapeMarkdown(typeof label === 'string' ? label : name), list(boxes)])
}

export const dialogForms: Record<string, TextForm> = { Dialog, Input: asked, Select: asked, Segmented: asked, TypedConfirm: asked, RecordInput: asked, Confirm: ({ node }) => `**${typeof node.props.label === 'string' ? escapeMarkdown(node.props.label) : ''}**`, ItemsInput: ({ node, children }) => blocks([labelled(typeof node.props.label === 'string' ? escapeMarkdown(node.props.label) : '', ''), ...children]), Checklist, Errors: () => '', ChoiceButton: ({ node }) => `**${typeof node.props.label === 'string' ? escapeMarkdown(node.props.label) : ''}**`, FunctionCall: ({ node, children }) => blocks([`**${typeof node.props.label === 'string' ? escapeMarkdown(node.props.label) : ''}**`, ...children]) }
