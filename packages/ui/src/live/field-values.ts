import type { FieldModel } from '@protobase/schema'
import { localeDecimal, parseNumberText, type DecimalSeparator } from '../format/number-text'
import { fileDiffers, filePatchValue } from './file-values'

const plainText = (value: unknown) => (value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value))

/**
 * What the editor's text input holds for a value of `field` as the API gives it: its text, a decimal with the `decimal`
 * separator of the language the app is in, as `toPatchValue` reads it. In Dutch, `1.234` with its point would be a thousand.
 */
export const toDraft = (field: FieldModel, value: unknown, decimal?: DecimalSeparator) => {
  const text = plainText(value)
  return field.type === 'decimal' && /^-?\d+\.\d+$/.test(text) ? text.replace('.', decimal ?? localeDecimal()) : text
}

const textEdited = new Set(['text', 'integer', 'bigint', 'decimal', 'date', 'currency', 'country', 'mail_sender'])

/**
 * Whether a form edits the field: not read-only, nor of a type it shows only. JSON is edited only by the field type the
 * view's `hints` choose for it (`.widget(name)`), as there is no built-in input for it.
 */
export { isEditable } from '@protobase/layout'

/** A field a record's form cannot leave empty: written through the API, never null and no boolean, which always holds a value. */
export const isRequiredOnEdit = (field: FieldModel) => !field.readOnly && !field.nullable && field.type !== 'boolean'

const numeric = new Set(['integer', 'bigint', 'decimal'])

// A JSON draft as the value it holds; text that is no JSON, such as one an address gives, as a JSON string
const jsonValue = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch (error) {
    if (error instanceof SyntaxError) return text
    throw error
  }
}

// A number as typed in the language the app is in, `12,50` or `1.234` in Dutch, as the API writes it; other text as it is,
// for the server to refuse
const numberText = (text: string, decimal: DecimalSeparator) => parseNumberText(text, decimal) ?? text

/** A draft as a condition compares it: a number as it will be sent, not as the language the app is in writes it, and any other draft as it is. */
export const comparedValue = (field: FieldModel | undefined, draft: unknown, decimal = localeDecimal()) =>
  field && numeric.has(field.type) && typeof draft === 'string' ? numberText(draft.trim(), decimal) : draft

/**
 * The JSON value to send for an edited field: integers become numbers, empty optional fields become null, and numbers
 * typed with the `decimal` separator of the language the app is in, whatever the browser's, are read as such.
 */
export const toPatchValue = (field: FieldModel, draft: unknown, decimal = localeDecimal()) => {
  if (field.type === 'boolean') return Boolean(draft)
  if (field.type === 'file') return filePatchValue(draft)
  const typed = String(draft).trim()
  if (typed === '') return field.nullable ? null : ''
  const text = numeric.has(field.type) ? numberText(typed, decimal) : typed
  if (field.type === 'integer') return Number(text)
  // A relation holds the other record's key, a number when that key is one
  if (field.type === 'relation') return typeof draft === 'number' ? draft : text
  if (textEdited.has(field.type) || field.type === 'enum') return text
  if (field.type === 'json') return jsonValue(text)
  throw new Error(`Not implemented: editing ${field.type} fields`)
}

/** The value a draft stands for, as the API gives one: null when empty, a boolean or number where the field holds one. */
export const fromDraft = (field: FieldModel, draft: unknown, decimal = localeDecimal()) => {
  if (field.type === 'boolean') return Boolean(draft)
  if (String(draft ?? '').trim() === '') return null
  return toPatchValue(field, draft, decimal)
}

/** The draft for a value, as the editor holds it: a boolean for a boolean field, else its text. */
export const toFieldDraft = (field: FieldModel, value: unknown, decimal?: DecimalSeparator) => (field.type === 'boolean' ? Boolean(value) : toDraft(field, value, decimal))

/** Whether the draft differs from what the server holds, comparing numbers by value, as typed with `decimal`. */
export const differs = (field: FieldModel, draft: unknown, stored: unknown, decimal = localeDecimal()) => {
  if (field.type === 'boolean') return Boolean(draft) !== Boolean(stored)
  if (field.type === 'file') return fileDiffers(draft, stored)
  const a = String(draft ?? '').trim()
  const b = plainText(stored)
  if (field.type === 'decimal' || field.type === 'integer') return a === '' || b === '' ? a !== b : Number(numberText(a, decimal)) !== Number(b)
  return a !== b
}
