import type { LayoutNode } from './node'

// A text that says how many, such as a button that reads "Import VM" for one and "Import 3 VMs" for several: one text
// for one, or none yet, another for several, its `#` the number.

/** A text for one, or none yet, and one for several, `#` in it standing for the count: `{ one: 'Import VM', other: 'Import # VMs' }`. */
export type CountedText = { one: string; other: string }

/** Whether `value` is a text that says how many. */
export const isCountedText = (value: unknown): value is CountedText =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !('type' in value) && typeof (value as CountedText).one === 'string' && typeof (value as CountedText).other === 'string' && Object.keys(value).length === 2

/** The text for `count`, `#` in it the count; a plain text as it is, and `undefined` for anything else, such as a `<Trans />`. */
export const countedText = (value: string | CountedText | LayoutNode | undefined, count: number): string | undefined => {
  if (typeof value === 'string') return value
  if (!isCountedText(value)) return
  return (count > 1 ? value.other : value.one).replaceAll('#', String(count))
}
