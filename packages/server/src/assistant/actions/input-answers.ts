import type { ActionInputModel } from '@protobase/schema'
import { shownInputs, type Locale } from '@protobase/schema/internal'
import { messages } from '../../locale/messages'
import type { InputError } from './answer-errors'
import { checklistBoxes } from './input-schema'

const text = messages('assistant/action')

const isEmpty = (value: unknown) => value === undefined || value === null || value === ''

const decimal = /^-?\d+(\.\d+)?$/
const date = /^\d{4}-\d{2}-\d{2}$/

// Why an answer is refused before the action runs, as its dialog refuses it, as the key of its words
const check = (input: ActionInputModel, value: unknown, record: Record<string, unknown>) => {
  if (input.kind === 'checklist') return checklistBoxes(input, record).every((box) => Array.isArray(value) && value.includes(box)) ? undefined : 'tickEvery'
  if (isEmpty(value)) return input.required && input.kind !== 'boolean' ? 'required' : undefined
  if (input.kind === 'boolean') return typeof value === 'boolean' ? undefined : 'invalidValue'
  if (input.kind === 'integer') return Number.isInteger(value) ? undefined : 'wholeNumber'
  if (input.kind === 'decimal') return decimal.test(String(value)) ? undefined : 'invalidNumber'
  if (input.kind === 'date') return date.test(String(value)) ? undefined : 'dateFormat'
  if (input.options && !input.options.some((option) => option.value === value)) return 'invalidChoice'
  if (input.kind !== 'custom' && typeof value !== 'string' && typeof value !== 'number') return 'invalidValue'
  return input.max !== undefined && String(value).length > input.max ? 'atMost' : undefined
}

// Each input's answer: what the client sent, else its default, a yes or no left unanswered no, as the dialog's switch starts
const answerOf = (input: ActionInputModel, answers: Readonly<Record<string, unknown>>) => {
  if (Object.hasOwn(answers, input.name)) return answers[input.name]
  return input.default ?? (input.kind === 'boolean' ? false : null)
}

/**
 * The answers of the inputs that show, as the action gets them, and what is wrong with them: an answer for no input, a
 * required one left empty, a number, date or choice that is none, a text too long, a checklist with a box left unticked.
 */
export const updateAnswers = (inputs: readonly ActionInputModel[], answers: Readonly<Record<string, unknown>>, record: Record<string, unknown>, locale: Locale) => {
  const all = Object.fromEntries(inputs.map((input) => [input.name, answerOf(input, answers)]))
  const shown = shownInputs([...inputs], all)
  const names = new Set(inputs.map((input) => input.name))
  const strays = Object.keys(answers).filter((name) => !names.has(name)).map((name): InputError => ({ input: name, message: text(locale)('noSuchInput', { name }) }))
  const refused = inputs.flatMap((input): InputError[] => {
    if (!shown.has(input.name)) return []
    const reason = check(input, all[input.name], record)
    return reason === undefined ? [] : [{ input: input.name, label: input.label, message: text(locale)(reason, { label: input.label, max: input.max ?? 0 }) }]
  })
  return { values: Object.fromEntries(Object.entries(all).filter(([name]) => shown.has(name))), errors: [...strays, ...refused] }
}
