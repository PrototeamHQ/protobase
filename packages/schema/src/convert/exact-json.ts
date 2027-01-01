import type { SheetCell } from './cell'
import { plainDecimal } from './number-text'

// Where the runtime passes it, a reviver sees each value's source text: a whole number past what a JavaScript number
// holds exactly keeps its digits as text, so a bigint field or a text field gets what was stated, not a rounded number
type ReviverContext = { source?: string }
const exactNumbers = (_key: string, value: unknown, context?: ReviverContext) => {
  if (typeof value !== 'number' || Number.isSafeInteger(value) || !context?.source) return value
  // One past the largest number there is (1e999) reads as infinite, which no field holds: it stays as it was written.
  if (!Number.isFinite(value)) return context.source
  if (!Number.isInteger(value)) return value
  const [whole, fraction = ''] = (plainDecimal(context.source) ?? context.source).split('.')
  return /^0*$/.test(fraction) ? whole : value
}

/** `JSON.parse` that keeps whole numbers too large for a JavaScript number as their digits. */
export const parseExactJson = (text: string): unknown => JSON.parse(text, exactNumbers as (key: string, value: unknown) => unknown)

/** A JSON value as a cell: a scalar as it is, a nested object or array as JSON, a missing one as an empty cell. */
export const jsonCell = (value: unknown): SheetCell => {
  if (value === undefined || value === null) return null
  if (typeof value === 'object') return { json: value }
  return value as string | number | boolean
}
