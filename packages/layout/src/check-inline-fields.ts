import { dateFieldText } from './field-format'
import type { DateFieldProps } from './inline-fields'
import type { LayoutNode, LayoutValue } from './node'

// Props of the field components that react-admin checks as they draw, checked here as the layout loads instead.

// What an option that reads the record, such as `currency: '{{currency}}'`, is checked with: a value Intl takes for
// it, as the record's own is not known before it draws; another such option is left out
const slotSamples: Record<string, string> = { currency: 'XXX', unit: 'meter', timeZone: 'UTC' }

const sampled = (options: LayoutValue | undefined) => {
  if (typeof options !== 'object' || options === null || Array.isArray(options)) return options
  return Object.fromEntries(Object.entries(options).flatMap(([name, value]) => (typeof value === 'string' && value.includes('{{') ? (slotSamples[name] === undefined ? [] : [[name, slotSamples[name]]]) : [[name, value]])))
}

// Whether Intl takes the locales and the options in the prop `name`, which it refuses with a RangeError or a TypeError
const intlProblem = (format: (locales: string | string[] | undefined, options: Record<string, LayoutValue> | undefined) => unknown, props: Record<string, LayoutValue>, name = 'options'): string[] => {
  try {
    format(props.locales as string | string[] | undefined, sampled(props[name]) as Record<string, LayoutValue> | undefined)
    return []
  } catch (error) {
    // The error's own text depends on the runtime, so the problem says what it means
    if (error instanceof RangeError || error instanceof TypeError) return [`"locales" or "${name}" holds a locale or an option Intl does not take, or a value it does not take for one`]
    throw error
  }
}

// Through the formatter the component draws with: a date-only one refuses timeStyle, a time-only one dateStyle
const dateProblem = (props: Record<string, LayoutValue>, name = 'options') =>
  intlProblem((_, options) => dateFieldText(0, { ...(props as DateFieldProps), options: options as DateFieldProps['options'] }, { now: 0, relative: String }), props, name)

/** Problems of a `NumberField`'s, `DateField`'s or `DateRangeField`'s locales and options, and of a `DateField` that would show nothing. */
export const inlineFieldProblems = ({ type, props }: LayoutNode): string[] => {
  if (type === 'NumberField') return intlProblem((locales, options) => new Intl.NumberFormat(locales, options as Intl.NumberFormatOptions), props)
  // Each end through the formatter it is drawn with, and `sameYear` on its own, as only some periods use it
  if (type === 'DateRangeField') {
    const problems = dateProblem(props)
    return problems.length > 0 ? problems : dateProblem(props, 'sameYear')
  }
  if (type !== 'DateField') return []
  if (props.showDate === false && props.showTime !== true) return ['cannot have showTime and showDate false at the same time']
  if (props.format === 'relative' && ['showDate', 'showTime', 'locales', 'options'].some((name) => props[name] !== undefined)) return ['format="relative" takes no showDate, showTime, locales or options: it reads in the reader\'s own words']
  return dateProblem(props)
}
