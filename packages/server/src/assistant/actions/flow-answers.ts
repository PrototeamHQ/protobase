import { isDateText, type ReaderTexts } from '@protobase/layout'
import type { Locale } from '@protobase/schema/internal'
import { messages } from '../../locale/messages'
import { appErrorText, type InputError } from './answer-errors'
import type { DialogInput } from './dialog-walk'

const text = messages('assistant/action')

const isEmpty = (value: unknown) => value === undefined || value === null || value === ''

// One address, as the browser's own email input takes it
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// The code of each refusal, the browser's where it makes the same check, with its built-in words
const codes = { required: 'required', 'answer-default': 'answerDefault', 'invalid-value': 'invalidValue', 'invalid-email': 'invalidEmail', 'invalid-number': 'invalidNumber', 'invalid-date': 'invalidDate', 'invalid-choice': 'invalidChoice' } as const

// A choice is chosen by its id, which a client may send as text or as a number
const chosen = (input: DialogInput, value: unknown) => input.choices?.find((choice) => String(choice.id) === String(value))

const check = (input: DialogInput, value: unknown, answered: boolean): keyof typeof codes | undefined => {
  // Asked only while a condition holds that the server cannot tell about: it need not be answered, but an answer is checked
  const asked = input.when.length === 0
  // A default that comes from the record or a read is answered by the client, so the person approves what goes out
  if (asked && !input.settled && !isEmpty(input.default) && !answered) return 'answer-default'
  if (isEmpty(value)) return asked && input.required ? 'required' : undefined
  if (typeof value !== 'string' && typeof value !== 'number') return 'invalid-value'
  if (input.type === 'email' && !email.test(String(value))) return 'invalid-email'
  if (input.type === 'number' && !Number.isFinite(Number(value))) return 'invalid-number'
  if (input.type === 'date' && !isDateText(String(value))) return 'invalid-date'
  if (input.choices && !chosen(input, value)) return 'invalid-choice'
  return
}

/**
 * What is wrong with one dialog's answers, `form` being every input's value, its written default where it was not
 * answered: an answer for no input, a required one left empty, one whose default comes from the record or a read left
 * unanswered, a text that is no email address, number or date for its type, and a choice that is none of its choices. An
 * input that does not draw is not checked. Worded by the app's `errors.<code>` texts with the input's label, else the
 * built-in words.
 */
export const flowAnswerErrors = (inputs: readonly DialogInput[], answers: Readonly<Record<string, unknown>>, form: Readonly<Record<string, unknown>>, texts: ReaderTexts | undefined, locale: Locale): InputError[] => {
  const names = new Set(inputs.map((input) => input.name))
  const strays = Object.keys(answers).filter((name) => !names.has(name)).map((name): InputError => ({ input: name, message: text(locale)('noSuchInput', { name }) }))
  const refused = inputs.flatMap((input): InputError[] => {
    if (input.hidden) return []
    const code = check(input, form[input.name], Object.hasOwn(answers, input.name))
    if (code === undefined) return []
    const params = { label: input.label }
    return [{ input: input.name, label: input.label, message: appErrorText(texts, code, params) ?? text(locale)(codes[code], params) }]
  })
  return [...strays, ...refused]
}

/** The answers with each choice as its own id, a number staying a number, as the browser posts the choice picked. */
export const choiceIds = (inputs: readonly DialogInput[], form: Readonly<Record<string, unknown>>) =>
  Object.fromEntries(Object.entries(form).map(([name, value]) => {
    const input = inputs.find((candidate) => candidate.name === name)
    const choice = input && chosen(input, value)
    return [name, choice ? choice.id : value]
  }))
