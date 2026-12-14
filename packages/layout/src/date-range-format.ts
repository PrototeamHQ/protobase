import { dateFieldText, defaultDateOptions, type DateTextInput } from './field-format'
import type { DateRangeFieldProps, IntlOptions } from './inline-fields'

// A period as a `DateRangeField` writes it: each end as a `DateField` writes it, one day once, and the first end in
// `sameYear`'s options when both ends fall in one year.

type RangeProps = Pick<DateRangeFieldProps, 'locales' | 'options' | 'sameYear' | 'separator'>

/** The separator between a period's ends when `separator` names none: an en dash between spaces. */
export const defaultRangeSeparator = ' – '

/** The period from `from` to `to`; the one end that has a date when the other has none. */
export const dateRangeText = (from: unknown, to: unknown, props: RangeProps, input: DateTextInput) => {
  const text = (value: unknown, options: IntlOptions | undefined) => dateFieldText(value, { ...(props.locales !== undefined && { locales: props.locales }), ...(options && { options }) }, input)
  const first = text(from, props.options)
  const last = text(to, props.options)
  if (first === '' || last === '' || first === last) return first || last
  // The year in the time zone the ends are written in, so a period is not split by the reader's own
  const year = (value: unknown) => {
    const timeZone = (props.options ?? defaultDateOptions(value))?.timeZone
    return text(value, { year: 'numeric', ...(timeZone !== undefined && { timeZone }) })
  }
  const head = props.sameYear && year(from) === year(to) ? text(from, props.sameYear) : first
  return `${head}${props.separator ?? defaultRangeSeparator}${last}`
}
