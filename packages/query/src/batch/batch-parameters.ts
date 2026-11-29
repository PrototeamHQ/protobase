import type { CompiledQuery } from 'kysely'
import { isDate } from 'node:util/types'

// A value with its own encoding (`toPostgres`), which node-postgres runs only as it sends the statement.
const hasOwnEncoding = (value: object) => typeof (value as { toPostgres?: unknown }).toPostgres === 'function'

// Each parameter as a value node-postgres converts without running any of its code, made from it here, where whatever
// of its code runs and fails fails before the batch sends anything: a text for a value it would call `toString()` on, a
// plain buffer over a typed array's or buffer's bytes, a plain date at a date's time, a plain array of such values, and
// the JSON text of an object. A value with its own encoding is refused, as converting it means running it.
const encoded = (value: unknown): unknown => {
  if (value === null || value === undefined) return value
  if (typeof value !== 'object') return String(value)
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength)
  if (isDate(value)) return new Date(Date.prototype.getTime.call(value))
  if (Array.isArray(value)) return Array.from(value, encoded)
  if (hasOwnEncoding(value)) throw new TypeError('A batch refuses a parameter with its own toPostgres encoding: pass the value it encodes to instead')
  return JSON.stringify(value)
}

/**
 * `query` with its parameters, also inside arrays, made into values the driver converts without running their code, so
 * one that fails to convert, such as a circular object, throws before anything is sent. A value with its own encoding is
 * refused.
 */
export const withParametersEncoded = (query: CompiledQuery): CompiledQuery => ({ ...query, parameters: query.parameters.map(encoded) })
