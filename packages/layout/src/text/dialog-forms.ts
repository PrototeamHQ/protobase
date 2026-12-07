import { formChoices, type ChoiceInputProps, type InputProps } from '../form-inputs'
import { headed, titleOf } from './headed'
import { escapeMarkdown, labelled, valueText } from './markdown'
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

export const dialogForms: Record<string, TextForm> = { Dialog, Input: asked, Select: asked, Segmented: asked, Errors: () => '' }
