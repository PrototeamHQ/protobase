import { bytesText, byteUnitsOf } from './bytes-format'
import { timeSpanText } from './duration-format'
import type { BooleanFieldProps, DateFieldProps, NumberFieldProps } from './inline-fields'

// How the field components turn a value into text, as react-admin's do (packages/ra-ui-materialui/src/field), shared
// by the web and the text form so both read the same.

/** Whether a field component shows its `emptyText` for `value`: as react-admin tests it, per component. */
export const isEmptyFieldValue = (type: string, value: unknown) => {
  if (type === 'BooleanField') return value !== true && value !== false
  if (type === 'NumberField' || type === 'UrlField') return value === null || value === undefined
  return value === null || value === undefined || value === ''
}

/** A value as `TextField` shows it: text as it is, anything else as its string; an object as JSON. */
export const textFieldText = (value: unknown) => (typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value))

/** A number as `NumberField` shows it, a numeric string read as its number first; with `format`, as that format writes it. */
export const numberFieldText = (value: unknown, { locales, options, format }: Pick<NumberFieldProps, 'locales' | 'options' | 'format'>, locale?: string) => {
  const shownIn = Array.isArray(locales) ? locales[0] : (locales ?? locale)
  const units = byteUnitsOf(format)
  if (units) return bytesText(value, shownIn, units)
  const span = timeSpanText(format, value, shownIn)
  if (span !== undefined) return span
  const number = typeof value === 'string' && value !== '' && !Number.isNaN(Number(value)) ? Number(value) : value
  return typeof number === 'number' ? number.toLocaleString(locales ?? locale, options) : String(number)
}

export type DateTextInput = {
  /** The reader's locale, used where the component names no `locales`; the runtime's default when omitted. */
  locale?: string
  /** Now, in milliseconds, which `format="relative"` counts from. */
  now: number
  /** How long ago a moment was, in seconds (negative for one to come), as the client words it; `short` in its narrow words, such as "12 min ago". */
  relative: (seconds: number, style?: 'short') => string
}

/** The options a date is written in when none are given: a date-only value's in UTC, so no time zone moves its day. */
export const defaultDateOptions = (value: unknown) => (typeof value === 'string' && value.length <= 10 ? { timeZone: 'UTC' } : undefined)

/** A date as `DateField` shows it: a date-only value such as `2026-02-15` in UTC, so no time zone moves its day. */
export const dateFieldText = (value: unknown, props: Pick<DateFieldProps, 'showDate' | 'showTime' | 'locales' | 'options' | 'format'>, input: DateTextInput) => {
  const date = value instanceof Date ? value : typeof value === 'string' || typeof value === 'number' ? new Date(value) : undefined
  // An unparseable value, such as `'soon'`, gives an invalid date, which no formatter takes
  if (!date || Number.isNaN(date.getTime())) return ''
  if (props.format === 'relative') return input.relative(Math.round((input.now - date.getTime()) / 1000))
  if (props.format === 'relative-short') return input.relative(Math.round((input.now - date.getTime()) / 1000), 'short')
  const { showDate = true, showTime = false, options } = props
  const locales = props.locales ?? input.locale
  if (showDate && showTime) return date.toLocaleString(locales, options)
  if (showTime) return date.toLocaleTimeString(locales, options)
  return date.toLocaleDateString(locales, options ?? defaultDateOptions(value))
}

/** The word for a boolean, as `BooleanField` labels its mark: `valueLabelTrue` or `valueLabelFalse`, else the client's yes or no. */
export const booleanFieldText = (value: boolean, props: Pick<BooleanFieldProps, 'valueLabelTrue' | 'valueLabelFalse'>, words: { yes: string; no: string }) =>
  value ? (props.valueLabelTrue ?? words.yes) : (props.valueLabelFalse ?? words.no)

// The schemes a link may follow; another, such as javascript: or data:, could run code, so its address shows as text.
const safeSchemes = new Set(['http:', 'https:', 'mailto:', 'tel:'])

/**
 * The address `UrlField` and a `Link`'s `href` link to: one with an `http:`, `https:`, `mailto:` or `tel:` scheme, one
 * of the app's declared `schemes` (`editor`), or a path on the app's own origin; `undefined` for any other, such as
 * another origin's `//host` or an empty one, which then shows as text.
 */
export const safeFieldUrl = (value: string, schemes: readonly string[] = []): string | undefined => {
  // Browsers drop leading control characters and spaces, and tabs and newlines anywhere, before reading the scheme
  // eslint-disable-next-line no-control-regex
  const read = value.replace(/^[\u0000- ]+/, '').replace(/[\t\n\r]/g, '')
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(read)?.[1]
  // A browser reads `//host` and `/\host`, and `\` as `/`, as another origin
  if (scheme === undefined) return read !== '' && !/^[/\\][/\\]/.test(read) && !read.startsWith('\\') && (read.startsWith('/') || !read.includes(':')) ? value : undefined
  const lower = scheme.toLowerCase()
  return safeSchemes.has(`${lower}:`) || schemes.includes(lower) ? value : undefined
}
