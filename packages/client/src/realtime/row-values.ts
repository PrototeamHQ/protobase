const numbers = new Set(['int2', 'int4', 'int8', 'numeric', 'float4', 'float8'])
const timestamps = new Set(['timestamp', 'timestamptz'])
const json = new Set(['json', 'jsonb'])

// A timestamp in Postgres' text format, `2026-11-27 04:08:53.549+00`, as JSON writes one: `2026-11-27T04:08:53.549+00:00`.
const isoTimestamp = (text: string) => text.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')

// A value in Postgres' text format, as the changes service sends it, in the JSON type Postgres gives the column's type.
const valueOf = (type: string | undefined, text: unknown) => {
  if (typeof text !== 'string' || type === undefined) return text
  if (numbers.has(type)) return Number(text)
  if (type === 'bool') return text === 't' || text === 'true'
  if (json.has(type)) return JSON.parse(text) as unknown
  if (timestamps.has(type)) return isoTimestamp(text)
  return text
}

/**
 * A row of a change, by column, each value typed as its column's type, which the live read names by the catalog's
 * names (`int8`, `bool`, `jsonb`, `timestamptz`); a column it names no type of keeps its text.
 */
export const rowValues = (columns: Readonly<Record<string, string>>, row: Record<string, unknown> | undefined) =>
  Object.fromEntries(Object.entries(row ?? {}).map(([column, text]) => [column, valueOf(columns[column], text)]))
