import { intlTakes } from './intl-options'
import type { LayoutNode, LayoutValue } from './node'

// Props of the field components that react-admin checks as they draw, checked here as the layout loads instead.

// What an option that reads the record, such as `currency: '{{currency}}'`, is checked with: a value Intl takes for
// it, as the record's own is not known before it draws; another such option is left out
const slotSamples: Record<string, string> = { currency: 'XXX', unit: 'meter', timeZone: 'UTC' }

// The counts of digits tried for the options that read one, such as `maximumFractionDigits`: which of them Intl takes
// depends on the other options
const digitSamples = Array.from({ length: 21 }, (_, digits) => digits)

const isSlot = (value: LayoutValue) => typeof value === 'string' && value.includes('{{')

const sampled = (options: Record<string, LayoutValue>, digits: number) =>
  Object.fromEntries(Object.entries(options).flatMap(([name, value]) => {
    if (!isSlot(value)) return [[name, value]]
    const sample = name.endsWith('Digits') ? digits : slotSamples[name]
    return sample === undefined ? [] : [[name, sample]]
  }))

const isTaken = (type: string, props: Record<string, LayoutValue>, name: string) => {
  const options = props[name]
  if (typeof options !== 'object' || options === null || Array.isArray(options)) return intlTakes(type, props, name)
  return digitSamples.some((digits) => intlTakes(type, { ...props, [name]: sampled(options as Record<string, LayoutValue>, digits) }, name))
}

const intlProblem = ({ type, props }: LayoutNode, name = 'options') =>
  isTaken(type, props, name) ? [] : [`"locales" or "${name}" holds a locale or an option Intl does not take, or a value it does not take for one`]

/** Problems of a `NumberField`'s, `DateField`'s or `DateRangeField`'s locales and options, and of a `DateField` that would show nothing. */
export const inlineFieldProblems = (node: LayoutNode): string[] => {
  const { type, props } = node
  if (type === 'NumberField') return intlProblem(node)
  // Each end through the formatter it is drawn with, and `sameYear` on its own, as only some periods use it
  if (type === 'DateRangeField') {
    const problems = intlProblem(node)
    return problems.length > 0 ? problems : intlProblem(node, 'sameYear')
  }
  if (type !== 'DateField') return []
  if (props.showDate === false && props.showTime !== true) return ['cannot have showTime and showDate false at the same time']
  if ((props.format === 'relative' || props.format === 'relative-short') && ['showDate', 'showTime', 'locales', 'options'].some((name) => props[name] !== undefined)) return [`format="${props.format}" takes no showDate, showTime, locales or options: it reads in the reader's own words`]
  return intlProblem(node)
}
