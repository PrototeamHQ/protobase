import type { ReaderTexts } from '@protobase/layout'
import type { Locale } from '@protobase/schema/internal'
import { messages } from '../../locale/messages'
import { appErrorText, type InputError } from './answer-errors'
import type { DialogInput } from './dialog-walk'

const text = messages('assistant/action')

const isEmpty = (value: unknown) => value === undefined || value === null || value === ''

// One address, as the browser's own email input takes it
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// The code of each refusal, the browser's where it makes the same check, with its built-in words
const codes = { required: 'required', 'invalid-value': 'invalidValue', 'invalid-email': 'invalidEmail', 'invalid-number': 'invalidNumber', 'invalid-choice': 'invalidChoice' } as const

const check = (input: DialogInput, value: unknown): keyof typeof codes | undefined => {
  if (isEmpty(value)) return input.required && input.when.length === 0 ? 'required' : undefined
  if (typeof value !== 'string' && typeof value !== 'number') return 'invalid-value'
  if (input.type === 'email' && !email.test(String(value))) return 'invalid-email'
  if (input.type === 'number' && !Number.isFinite(Number(value))) return 'invalid-number'
  if (input.choices && !input.choices.some((choice) => choice.id === value)) return 'invalid-choice'
  return
}

/**
 * What is wrong with a flow's answers, `form` being every input's value, its default where it was not answered: an
 * answer for no input, a required one left empty unless a `Show` may hide it, a text that is no email address or number
 * for its type, and a choice that is none of its choices. Worded by the app's `errors.<code>` texts with the input's
 * label, else the built-in words.
 */
export const flowAnswerErrors = (inputs: readonly DialogInput[], answers: Readonly<Record<string, unknown>>, form: Readonly<Record<string, unknown>>, texts: ReaderTexts | undefined, locale: Locale): InputError[] => {
  const names = new Set(inputs.map((input) => input.name))
  const strays = Object.keys(answers).filter((name) => !names.has(name)).map((name): InputError => ({ input: name, message: text(locale)('noSuchInput', { name }) }))
  const refused = inputs.flatMap((input): InputError[] => {
    const code = check(input, form[input.name])
    if (code === undefined) return []
    const params = { label: input.label }
    return [{ input: input.name, label: input.label, message: appErrorText(texts, code, params) ?? text(locale)(codes[code], params) }]
  })
  return [...strays, ...refused]
}
