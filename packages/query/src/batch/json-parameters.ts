import type { CompiledQuery } from 'kysely'

// A value with its own encoding (`toPostgres`), which node-postgres runs only as it sends the statement.
const hasOwnEncoding = (value: object) => typeof (value as { toPostgres?: unknown }).toPostgres === 'function'

// A plain object, which node-postgres sends as its JSON text; a date, a buffer or an array it sends as it encodes them.
const isJsonObject = (value: object) => !(value instanceof Date) && !ArrayBuffer.isView(value) && !Array.isArray(value)

const encoded = (value: unknown): unknown => {
  if (typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) return value.map(encoded)
  if (hasOwnEncoding(value)) throw new TypeError('A batch refuses a parameter with its own toPostgres encoding: pass the value it encodes to instead')
  return isJsonObject(value) ? JSON.stringify(value) : value
}

/**
 * `query` with its JSON parameters, also inside arrays, as the text the driver would send for them: one that cannot be
 * encoded, such as a circular one, throws now rather than as its statement is sent. A value with its own encoding,
 * which could fail only then, is refused.
 */
export const withJsonEncoded = (query: CompiledQuery): CompiledQuery => ({ ...query, parameters: query.parameters.map(encoded) })
