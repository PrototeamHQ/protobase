import type { FieldModel, ResourceModel } from '@protobase/schema'

// A timestamp in Postgres' text format, `2026-11-27 04:08:53.549+00`, as JSON writes one: `2026-11-27T04:08:53.549+00:00`.
const isoTimestamp = (text: string) => text.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')

// A value in Postgres' text format, as the changes service sends it, in the JSON type Postgres gives the column's type.
const valueOf = (field: FieldModel | undefined, text: unknown) => {
  if (typeof text !== 'string' || !field) return text
  if (field.type === 'integer' || field.type === 'bigint' || field.type === 'decimal') return Number(text)
  if (field.type === 'boolean') return text === 't' || text === 'true'
  if (field.type === 'json') return JSON.parse(text) as unknown
  if (field.type === 'timestamp') return isoTimestamp(text)
  return text
}

/** A row of a change, by column, each value typed as the resource's field of that column is. */
export const rowValues = (resource: ResourceModel, row: Record<string, unknown> | undefined) => {
  const fields = new Map(Object.values(resource.fields).map((field) => [field.column, field]))
  return Object.fromEntries(Object.entries(row ?? {}).map(([column, text]) => [column, valueOf(fields.get(column), text)]))
}
