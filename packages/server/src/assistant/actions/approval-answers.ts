import type { ActionInputModel } from '@protobase/schema'
import { shown, type ApprovalField, type WriteTexts } from '../write-prompts'
import type { DialogInput } from './dialog-walk'

const isEmpty = (value: unknown) => value === undefined || value === null || value === ''

const valueText = (value: unknown) => shown(typeof value === 'string' ? value : JSON.stringify(value))

/**
 * Each value a dialog posts by its input's label, a choice by its name: its answer, or its default written in the
 * dialog, whether or not it draws, as the browser's form keeps it. A choice's name comes from the read that lists it;
 * an approval holds only while the run would show the same, so a changed name asks again.
 */
export const flowApprovalFields = (inputs: readonly DialogInput[], form: Readonly<Record<string, unknown>>): ApprovalField[] =>
  inputs.flatMap((input) => {
    const value = form[input.name]
    if (isEmpty(value)) return []
    const choice = input.choices?.find((candidate) => String(candidate.id) === String(value))
    return [{ label: shown(input.label), value: choice ? shown(choice.name) : valueText(value) }]
  })

const updateValueText = (input: ActionInputModel, value: unknown, text: WriteTexts) => {
  if (input.kind === 'secret') return text('hidden')
  if (isEmpty(value) || (Array.isArray(value) && value.length === 0)) return text('empty')
  if (typeof value === 'boolean') return value ? text('yes') : text('no')
  const option = input.options?.find((candidate) => candidate.value === value)
  if (option) return shown(option.label)
  return Array.isArray(value) ? shown(value.map(String).join(', ')) : valueText(value)
}

/** Each of an update's answers that shows by its input's label: a choice by its label, a secret hidden. */
export const updateApprovalFields = (inputs: readonly ActionInputModel[], values: Readonly<Record<string, unknown>>, text: WriteTexts): ApprovalField[] =>
  inputs.flatMap((input) => (Object.hasOwn(values, input.name) ? [{ label: shown(input.label), value: updateValueText(input, values[input.name], text) }] : []))
