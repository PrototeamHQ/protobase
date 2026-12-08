import { text } from '../pages/messages'
import type { FormError } from './form-errors'

/** What a drawn input asks for, as the form checks it before the flow goes on. */
export type InputRule = { label: string; required: boolean; type?: 'text' | 'email' | 'number' }

const isEmpty = (value: unknown) => value === undefined || value === null || value === ''

// One address, as the browser's own email input takes it
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * The answers the browser refuses, each under its input: a required one left empty (`required`), and one that is no
 * email address (`invalid-email`) or number (`invalid-number`) for its type. The app's `errors.<code>` texts word them
 * over the built-in words, with the input's `label`.
 */
export const validationErrors = (rules: ReadonlyMap<string, InputRule>, values: Readonly<Record<string, unknown>>): FormError[] =>
  [...rules].flatMap(([field, rule]): FormError[] => {
    const value = values[field]
    const params = { label: rule.label }
    if (isEmpty(value)) return rule.required ? [{ field, code: 'required', params, message: text('inputRequired', params) }] : []
    if (rule.type === 'email' && !email.test(String(value))) return [{ field, code: 'invalid-email', params, message: text('inputEmail') }]
    if (rule.type === 'number' && !Number.isFinite(Number(value))) return [{ field, code: 'invalid-number', params, message: text('inputNumber') }]
    return []
  })
