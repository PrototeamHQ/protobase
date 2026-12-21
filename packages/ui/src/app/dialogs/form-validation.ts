import { isDateText } from '@protobase/layout'
import { text } from './messages'
import type { FormError } from './form-errors'

/**
 * What a drawn input asks for, as the form checks it before the flow goes on: `matches` the text a `TypedConfirm`
 * takes, and `every` the ids a `Checklist` with `all` must hold.
 */
export type InputRule = {
  label: string
  required: boolean
  type?: 'text' | 'email' | 'number' | 'date'
  matches?: string
  every?: readonly (string | number)[]
  /** A regular expression the whole answer must match, and what its refusal says. */
  pattern?: string
  patternText?: string
  /** The fewest characters an answer takes, and what its refusal says, the browser's own words where it gave them. */
  minLength?: number
  minLengthText?: string
  /** What a required answer left empty says, in place of Protobase's. */
  requiredText?: string
  /** What an answer that is no email address says, in place of Protobase's. */
  emailText?: string
  /** Rules the answer must each match, with their own words, checked in order. */
  patterns?: ReadonlyArray<{ match: string; text: string }>
  /** `trimmed-lowercase` checks the answer trimmed and lowercased. */
  checkAs?: 'trimmed-lowercase'
  /** The starting value an answer must differ from. */
  unchanged?: unknown
}

const isEmpty = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)

const ids = (value: unknown) => new Set(Array.isArray(value) ? value.map(String) : [])

// One address, as the browser's own email input takes it
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * The answers the browser refuses, each under its input: a required one left empty (`required`), one that is no
 * email address (`invalid-email`), number (`invalid-number`) or date as `YYYY-MM-DD` (`invalid-date`) for its type, a typed confirmation that is not its text
 * (`not-typed`, with that `text`), and a checklist that must be ticked in full with a box left (`not-all-ticked`). The
 * app's `errors.<code>` texts word them over the built-in words, with the input's `label`.
 */
export const validationErrors = (rules: ReadonlyMap<string, InputRule>, values: Readonly<Record<string, unknown>>): FormError[] =>
  [...rules].flatMap(([field, rule]): FormError[] => {
    const value = values[field]
    const params = { label: rule.label }
    if (rule.matches !== undefined) return String(value ?? '').trim() === rule.matches ? [] : [{ field, code: 'not-typed', params: { ...params, text: rule.matches }, message: text('inputNotTyped', { text: rule.matches }) }]
    if (rule.every && rule.every.some((id) => !ids(value).has(String(id)))) return [{ field, code: 'not-all-ticked', params, message: text('inputNotAllTicked') }]
    // An input that shows no label is named by nothing in its message
    if (isEmpty(value)) return rule.required ? [{ field, code: 'required', params, message: rule.requiredText ?? (rule.label === '' ? text('inputRequiredUnnamed') : text('inputRequired', params)) }] : []
    if (rule.type === 'email' && !email.test(String(value))) return [{ field, code: 'invalid-email', params, message: rule.emailText ?? text('inputEmail') }]
    if (rule.type === 'number' && !Number.isFinite(Number(value))) return [{ field, code: 'invalid-number', params, message: text('inputNumber') }]
    if (rule.type === 'date' && !isDateText(String(value))) return [{ field, code: 'invalid-date', params, message: text('inputDate') }]
    if (rule.minLength !== undefined && String(value).length < rule.minLength) return [{ field, code: 'too-short', params: { ...params, count: rule.minLength }, message: rule.minLengthText ?? text('inputTooShort', { count: rule.minLength }) }]
    // The answer as the call will take it, such as trimmed and lowercased, without changing what is typed
    const checked = rule.checkAs === 'trimmed-lowercase' ? String(value).trim().toLowerCase() : String(value)
    const unmatched = rule.patterns?.find((each) => !new RegExp(each.match, 'u').test(checked))
    if (unmatched) return [{ field, code: 'invalid-pattern', params, message: unmatched.text }]
    if (rule.pattern !== undefined && !new RegExp(rule.pattern, 'u').test(String(value))) return [{ field, code: 'invalid-pattern', params, message: rule.patternText ?? text('inputPattern') }]
    // Unchanged as the answer is checked, so the current address typed in capitals or with spaces is unchanged too
    const as = (each: unknown) => (rule.checkAs === 'trimmed-lowercase' ? String(each ?? '').trim().toLowerCase() : String(each ?? ''))
    if (Object.hasOwn(rule, 'unchanged') && as(value) === as(rule.unchanged)) return [{ field, code: 'unchanged', params, message: text('inputUnchanged') }]
    return []
  })
