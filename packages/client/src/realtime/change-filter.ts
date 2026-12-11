import type { FieldModel, ResourceModel } from '@protobase/schema'

// The realtime-js operators a live query can follow, as the resource's filter writes them.
const comparisons: Record<string, string> = { eq: '=', neq: '!=', lt: '<', lte: '<=', gt: '>', gte: '>=' }

const quoted = (text: string) => JSON.stringify(text)

// A value as the filter writes it for the field: a boolean bare, anything else quoted, which the API reads as the field's type.
const literal = (field: FieldModel, value: string) => {
  if (field.type === 'boolean' && (value === 'true' || value === 'false')) return value
  return quoted(value)
}

// `in.(a,b)`'s values, each unquoted when written in double quotes.
const listed = (text: string) => {
  const inner = /^\((.*)\)$/.exec(text)?.[1]
  if (inner === undefined) return
  return inner.split(',').map((value) => value.trim().replace(/^"(.*)"$/, '$1'))
}

/**
 * A realtime-js `filter`, `column=operator.value`, as the resource's list filter: `eq`, `neq`, `lt`, `lte`, `gt`,
 * `gte`, `in.(a,b)` and `is.null`, `is.true` or `is.false`, one condition. An error text for anything else, such as a
 * text pattern (`like`, `ilike`), which a live query cannot follow, or a column the resource has no field for.
 */
export const changeFilter = (resource: ResourceModel, filter: string): string | { error: string } => {
  const match = /^([^=]+)=([a-z]+)\.(.*)$/s.exec(filter)
  if (!match) return { error: `invalid filter ${filter}: write it as column=operator.value` }
  const [, column, operator, value] = match as unknown as [string, string, string, string]
  const field = Object.values(resource.fields).find((candidate) => candidate.column === column)
  if (!field) return { error: `invalid column for filter ${column}` }
  const comparison = comparisons[operator]
  if (comparison) return `${field.name} ${comparison} ${literal(field, value)}`
  if (operator === 'in') {
    const values = listed(value)
    if (!values || values.length === 0) return { error: `invalid filter ${filter}: write in.(a,b)` }
    return `in(${[field.name, ...values.map((one) => literal(field, one))].join(', ')})`
  }
  if (operator === 'is' && value === 'null') return `isNull(${field.name})`
  if (operator === 'is' && field.type === 'boolean' && (value === 'true' || value === 'false')) return `${field.name} = ${value}`
  return { error: `filter operator ${operator} is not supported: a live query follows eq, neq, lt, lte, gt, gte, in and is` }
}
