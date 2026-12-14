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
  // The time zone and calendar the ends are written in, so neither the year compared nor `sameYear` moves to others
  const placed = (value: unknown, options: IntlOptions): IntlOptions => {
    const { timeZone, calendar }: IntlOptions = props.options ?? defaultDateOptions(value) ?? {}
    return { ...(timeZone !== undefined && { timeZone }), ...(calendar !== undefined && { calendar }), ...options }
  }
  const year = (value: unknown) => text(value, placed(value, { year: 'numeric' }))
  const head = props.sameYear && year(from) === year(to) ? text(from, placed(from, props.sameYear)) : first
  return `${head}${props.separator ?? defaultRangeSeparator}${last}`
}
