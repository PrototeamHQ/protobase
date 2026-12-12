import type { ChangeCondition } from '../../live/token/change-condition'
import type { Condition, Filter } from '../parse-filter'
import { columnConstant, type ColumnType } from './column-constant'
import { joined, type Built } from './policy-condition'

const comparisons = { eq: 'eq', neq: 'neq', lt: 'lt', lte: 'lte', gt: 'gt', gte: 'gte' } as const

const negate = (built: Built, negated: boolean): Built => {
  if (!negated || (typeof built === 'object' && 'refused' in built)) return built
  return typeof built === 'boolean' ? !built : { not: built }
}

const conditionOf = (filter: Condition, columns: ReadonlyMap<string, ColumnType>): Built => {
  const { field, operator, value, quantifier } = filter
  const type = columns.get(field.column)
  if (!type) return { refused: `names ${field.column}, which is no column of the table` }
  if (field.json.length > 0) return { refused: `reads a JSON path of ${field.column}, which the change stream has no form of` }
  if (quantifier) return { refused: `uses ${operator}(${quantifier}), which the change stream has no form of` }
  if (operator === 'is') {
    if (value === 'null') return { is_null: field.column }
    if (value === 'not_null') return { not: { is_null: field.column } }
    // Never null, as `is` is, so `not.` lets in the nulls.
    if ((value === 'true' || value === 'false') && type.type === 'bool') return { and: [{ not: { is_null: field.column } }, { eq: [field.column, value === 'true'] }] }
    return { refused: `uses is.${String(value)}, which the change stream has no form of` }
  }
  if (operator === 'in') {
    const values = (value as string[]).map((one) => columnConstant(type, one, false))
    if (values.some((one) => one === undefined)) return { refused: `compares ${field.column} with a list the change stream compares differently` }
    return values.length === 0 ? false : { in: [field.column, values as Exclude<(typeof values)[number], undefined>[]] }
  }
  const name = comparisons[operator as keyof typeof comparisons]
  if (!name) return { refused: `uses ${operator}, which the change stream has no form of` }
  const constant = columnConstant(type, value as string, name !== 'eq' && name !== 'neq')
  if (constant === undefined) return { refused: `compares ${field.column}, of type ${type.type}, with ${name} in a way the change stream does not` }
  return { [name]: [field.column, constant] } as ChangeCondition
}

const filterOf = (filter: Filter, columns: ReadonlyMap<string, ColumnType>): Built => {
  if (filter.kind === 'condition') return negate(conditionOf(filter, columns), filter.negated)
  return negate(joined(filter.args.map((arg) => filterOf(arg, columns)), filter.kind), filter.negated)
}

/**
 * A read's filters, all of which hold, as a condition on the row: `eq`, `neq`, `lt`, `lte`, `gt`, `gte`, `in` and `is`,
 * `not.` before them, and `and` and `or` trees, on the table's own columns, as the change stream compares them as
 * Postgres does. `{ refused }` for any other, such as `like` or a JSON path.
 */
export const filterCondition = (filters: readonly Filter[], columns: ReadonlyMap<string, ColumnType>): Built => filterOf({ kind: 'and', negated: false, args: [...filters] }, columns)
