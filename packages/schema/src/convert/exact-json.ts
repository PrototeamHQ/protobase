import type { SheetCell } from './cell'

// Where the runtime passes it, a reviver sees each value's source text: a whole number past what a JavaScript number
// holds exactly keeps its digits as text, so a bigint field or a text field gets what was stated, not a rounded number
type ReviverContext = { source?: string }
const exactNumbers = (_key: string, value: unknown, context?: ReviverContext) =>
  typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value) && context?.source && /^-?\d+$/.test(context.source) ? context.source : value

/** `JSON.parse` that keeps whole numbers too large for a JavaScript number as their digits. */
export const parseExactJson = (text: string): unknown => JSON.parse(text, exactNumbers as (key: string, value: unknown) => unknown)

/** A JSON value as a cell: a scalar as it is, a nested object or array as JSON, a missing one as an empty cell. */
export const jsonCell = (value: unknown): SheetCell => {
  if (value === undefined || value === null) return null
  if (typeof value === 'object') return { json: value }
  return value as string | number | boolean
}
