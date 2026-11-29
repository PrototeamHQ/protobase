import type { CompiledQuery } from 'kysely'

// A value with its own encoding (`toPostgres`), which node-postgres runs only as it sends the statement.
const hasOwnEncoding = (value: object) => typeof (value as { toPostgres?: unknown }).toPostgres === 'function'

// Each parameter as node-postgres converts it where converting can fail: a typed array view to a buffer over the same
// bytes, a plain object to its JSON text. A date, a buffer and every other value it converts without failing.
const encoded = (value: unknown): unknown => {
  if (typeof value !== 'object' || value === null || value instanceof Buffer || value instanceof Date) return value
  if (Array.isArray(value)) return value.map(encoded)
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength)
  if (hasOwnEncoding(value)) throw new TypeError('A batch refuses a parameter with its own toPostgres encoding: pass the value it encodes to instead')
  return JSON.stringify(value)
}

/**
 * `query` with its parameters, also inside arrays, converted now where the driver's conversion could fail as it sends
 * the statement: one that cannot be converted, such as a circular object, throws before anything is sent. A value with
 * its own encoding, which could fail only then, is refused.
 */
export const withParametersEncoded = (query: CompiledQuery): CompiledQuery => ({ ...query, parameters: query.parameters.map(encoded) })
