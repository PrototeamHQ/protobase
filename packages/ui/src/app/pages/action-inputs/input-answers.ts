import { shownInputs } from '@protobase/schema/internal'
import type { ActionInputModel, FieldModel, FieldType, FieldViewModel } from '@protobase/schema'
import { toDraft, toPatchValue } from '../../../live/field-values'
import { isChosen, type Draft } from '../../create/create-values'
import { text } from '../messages'
import { isAnswer } from '../../state/form-state-store'

const fieldTypes: Record<Exclude<ActionInputModel['kind'], 'choice' | 'checklist'>, FieldType> = { text: 'text', integer: 'integer', decimal: 'decimal', boolean: 'boolean', date: 'date', secret: 'text' }

/** The field an input is edited as, so the create form's editors edit it: a choice of options is an enum, of records a relation. */
export const inputField = (input: ActionInputModel): FieldModel => {
  const base = { name: input.name, column: input.name, nullable: true, readOnly: false, filterable: false, sortable: false, aliases: [] }
  if (input.kind === 'checklist') return { ...base, type: 'json' }
  if (input.kind !== 'choice') return { ...base, type: fieldTypes[input.kind] }
  if (input.resource !== undefined) return { ...base, type: 'relation', relation: { resource: input.resource, columns: [input.name] } }
  return { ...base, type: 'enum', enumValues: (input.options ?? []).map((option) => option.value) }
}

/** The view hints an input's editor reads: its label, a box that grows for a multiline text, a choice's labels. */
export const inputHints = (input: ActionInputModel): FieldViewModel => ({
  label: input.label,
  ...(input.multiline && { multiline: true }),
  ...(input.options && { valueLabels: Object.fromEntries(input.options.map((option) => [option.value, option.label])) }),
})

/**
 * What each input holds when the dialog opens: its default, as its editor holds it, or for a text with `from` the value
 * of that field of the one record it opens on.
 */
export const startingAnswers = (inputs: ActionInputModel[], records: ReadonlyArray<Record<string, unknown>> = []): Draft =>
  Object.fromEntries(
    inputs.map((input) => {
      if (input.kind === 'checklist') return [input.name, []]
      if (input.kind === 'boolean') return [input.name, Boolean(input.default)]
      if (input.kind === 'text' && input.from !== undefined) return [input.name, toDraft(inputField(input), records.length === 1 ? records[0]![input.from] : null)]
      return [input.name, toDraft(inputField(input), input.default)]
    }),
  )

// An answer as the handler gets it: null when empty, a number for an integer, a chosen record's key, a checklist's ticked boxes, a secret as typed.
const answerOf = (input: ActionInputModel, held: unknown) => {
  if (input.kind === 'checklist') return Array.isArray(held) ? held : []
  // A secret goes to the handler exactly as typed, never trimmed.
  if (input.kind === 'secret') return typeof held === 'string' && held !== '' ? held : null
  if (isChosen(held)) return held.key
  // A record's key given as the default, before anything is picked.
  if (input.resource !== undefined) return String(held ?? '') === '' ? null : String(held)
  return toPatchValue(inputField(input), held)
}

/** The answers of the inputs that show, as the handler gets them in `values`, and the names of those that show. */
export const answeredValues = (inputs: ActionInputModel[], draft: Draft) => {
  const all = Object.fromEntries(inputs.map((input) => [input.name, answerOf(input, draft[input.name])]))
  const shown = shownInputs(inputs, all)
  return { shown, values: Object.fromEntries(Object.entries(all).filter(([name]) => shown.has(name))) }
}

/**
 * What `@form.filled`, `@form.answered` and `@form.has.<input>` read of an inputs dialog: of the inputs it shows only,
 * so a required input its `when` hides keeps no button held.
 */
export const answeredState = (inputs: ActionInputModel[], values: Record<string, unknown>, shown: ReadonlySet<string>) => {
  const showing = inputs.filter((input) => shown.has(input.name))
  return {
    filled: showing.every((input) => input.required !== true || isAnswer(values[input.name])),
    answered: showing.every((input) => isAnswer(values[input.name])),
    has: Object.fromEntries(showing.map((input) => [input.name, isAnswer(values[input.name])])),
  }
}

const decimal = /^-?\d+(\.\d+)?$/
const date = /^\d{4}-\d{2}-\d{2}$/

// Why an answer is refused before the action runs, if it is; a checklist's while one of its `boxes` is not ticked.
const refusal = (input: ActionInputModel, value: unknown, boxes: string[]) => {
  if (input.kind === 'checklist') {
    const left = boxes.filter((box) => !(Array.isArray(value) && value.includes(box))).length
    return left === 0 ? undefined : text('tickEvery', { count: left })
  }
  if (value === null || value === '') return input.required ? text('required') : undefined
  if (input.kind === 'integer' && !Number.isInteger(value)) return text('wholeNumber')
  if (input.kind === 'decimal' && !decimal.test(String(value))) return text('number')
  if (input.kind === 'date' && !date.test(String(value))) return text('dateFormat')
  if (input.max !== undefined && String(value).length > input.max) return text('atMost', { max: input.max })
  return undefined
}

/**
 * What is wrong with the answers that show, by input name: one left empty that is required, a number that is none, a
 * text too long, a checklist with a box of `boxes` (by input name) left unticked.
 */
export const refusedAnswers = (inputs: ActionInputModel[], values: Record<string, unknown>, boxes: Record<string, string[]> = {}) =>
  Object.fromEntries(
    inputs.flatMap((input) => {
      if (!Object.hasOwn(values, input.name)) return []
      const reason = refusal(input, values[input.name], boxes[input.name] ?? [])
      return reason ? [[input.name, reason]] : []
    }),
  )
