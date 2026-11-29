import type { CompiledQuery } from 'kysely'

// A plain object, which node-postgres sends as its JSON text; a date, a buffer, an array or a value with its own
// encoding (`toPostgres`) it sends as it encodes them.
const isJsonObject = (value: unknown) =>
  typeof value === 'object' && value !== null && !(value instanceof Date) && !ArrayBuffer.isView(value) && !Array.isArray(value) && typeof (value as { toPostgres?: unknown }).toPostgres !== 'function'

const encoded = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(encoded)
  return isJsonObject(value) ? JSON.stringify(value) : value
}

/**
 * `query` with its JSON parameters, also inside arrays, as the text the driver would send for them: one that cannot be
 * encoded, such as a circular one, throws now rather than as its statement is sent.
 */
export const withJsonEncoded = (query: CompiledQuery): CompiledQuery => ({ ...query, parameters: query.parameters.map(encoded) })
