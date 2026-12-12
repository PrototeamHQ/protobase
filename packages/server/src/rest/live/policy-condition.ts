import type { ChangeCondition } from '../../live/token/change-condition'
import { columnConstant, type ColumnType } from './column-constant'
import type { Operand, PolicyTerm } from './policy-terms'

/**
 * A condition on the row as the change stream takes it, or `true` or `false` when it holds for every row or none;
 * `{ refused }` with why it has no such form.
 */
export type Built = ChangeCondition | boolean | { refused: string }

/** The caller constants' values as Postgres prints them, by their SQL; null for SQL's null. */
export type CallerValues = ReadonlyMap<string, string | null>

const operators = { '=': 'eq', '<>': 'neq', '<': 'lt', '<=': 'lte', '>': 'gt', '>=': 'gte' } as const
const flipped = { '=': '=', '<>': '<>', '<': '>', '<=': '>=', '>': '<', '>=': '<=' } as const

const isRefusal = (built: Built): built is { refused: string } => typeof built === 'object' && 'refused' in built

/** The SQL of a comparison of two caller constants, which is itself one, decided when the token is minted. */
export const comparedSql = (left: string, op: string, right: string) => `(${left}) ${op} (${right})`

/** Every caller constant a term needs the value of, as SQL. */
export const constantsOf = (term: PolicyTerm): string[] => {
  if ('and' in term) return term.and.flatMap(constantsOf)
  if ('or' in term) return term.or.flatMap(constantsOf)
  if ('not' in term) return constantsOf(term.not)
  if ('constant' in term) return [term.constant]
  if ('in' in term) return term.values
  if ('compare' in term) {
    const { left, right, compare } = term
    if ('constant' in left && 'constant' in right) return [comparedSql(left.constant, compare, right.constant)]
    return [left, right].flatMap((side) => ('constant' in side ? [side.constant] : []))
  }
  return []
}

// A null caller value makes its comparison unknown for every row: no row is let in, which only a NOT could turn around.
const unknown = (negated: boolean): Built => (negated ? { refused: 'compares with a caller value that is null, under NOT' } : false)

const booleanOf = (value: string | null | undefined, negated: boolean): Built => {
  if (value === null || value === undefined) return unknown(negated)
  if (value === 'true' || value === 't') return true
  if (value === 'false' || value === 'f') return false
  return { refused: 'tests a caller value that is no boolean' }
}

// A column operand's type, as it compares: a column cast to text compares as its text, which holds only for text types.
const typeOf = (operand: { column: string; text?: true }, columns: ReadonlyMap<string, ColumnType>) => {
  const type = columns.get(operand.column)
  if (!type || !operand.text) return type
  return type.type === 'text' || type.type === 'varchar' ? type : undefined
}

/** Conditions all or any of which hold, `true` and `false` folded in; the first refusal among them, if any. */
export const joined = (args: Built[], kind: 'and' | 'or'): Built => {
  const refused = args.find(isRefusal)
  if (refused) return refused
  const decisive = kind === 'and' ? false : true
  if (args.includes(decisive)) return decisive
  const conditions = args.filter((arg): arg is ChangeCondition => typeof arg === 'object')
  if (conditions.length === 0) return !decisive
  if (conditions.length === 1) return conditions[0]!
  return kind === 'and' ? { and: conditions } : { or: conditions }
}

const build = (term: PolicyTerm, values: CallerValues, columns: ReadonlyMap<string, ColumnType>, negated: boolean): Built => {
  if ('and' in term) return joined(term.and.map((arg) => build(arg, values, columns, negated)), 'and')
  if ('or' in term) return joined(term.or.map((arg) => build(arg, values, columns, negated)), 'or')
  if ('not' in term) {
    const arg = build(term.not, values, columns, !negated)
    return typeof arg === 'boolean' ? !arg : isRefusal(arg) ? arg : { not: arg }
  }
  if ('constant' in term) return booleanOf(values.get(term.constant), negated)
  if ('truthy' in term) return columns.get(term.truthy)?.type === 'bool' ? { eq: [term.truthy, true] } : { refused: `tests ${term.truthy}, which is no boolean column, as a condition` }
  if ('isNull' in term) {
    if (!columns.has(term.isNull)) return { refused: `names ${term.isNull}, which is no column of the table` }
    return term.negated ? { not: { is_null: term.isNull } } : { is_null: term.isNull }
  }
  if ('in' in term) {
    const column = term.in
    const type = 'column' in column ? typeOf(column, columns) : undefined
    if (!('column' in column) || !type) return { refused: 'compares an expression with a list' }
    const texts = term.values.map((sql) => values.get(sql))
    if (texts.includes(null) && negated) return unknown(negated)
    const constants = texts.filter((text): text is string => typeof text === 'string').map((text) => columnConstant(type, text, false))
    if (constants.some((constant) => constant === undefined)) return { refused: `compares ${column.column} with a list the change stream compares differently` }
    return constants.length === 0 ? false : { in: [column.column, constants as Exclude<(typeof constants)[number], undefined>[]] }
  }
  const { left, right, compare } = term
  if ('constant' in left && 'constant' in right) return booleanOf(values.get(comparedSql(left.constant, compare, right.constant)), negated)
  // The column on the left, as the stream compares it.
  const [column, constant, op] = 'column' in left ? [left, right, compare] : [right as Operand, left, flipped[compare]]
  if (!('column' in column) || !('constant' in constant)) return { refused: 'compares two columns of the row' }
  const type = typeOf(column, columns)
  if (!type) return { refused: `compares ${column.column} under a cast or a column the table has not` }
  const text = values.get(constant.constant)
  if (text === null || text === undefined) return unknown(negated)
  const value = columnConstant(type, text, op !== '=' && op !== '<>')
  if (value === undefined) return { refused: `compares ${column.column}, of type ${type.type}, in a way the change stream does not` }
  return { [operators[op]]: [column.column, value] } as ChangeCondition
}

/** A policy's term as a condition on the row, with the caller's values and the table's column types. */
export const policyCondition = (term: PolicyTerm, values: CallerValues, columns: ReadonlyMap<string, ColumnType>): Built => build(term, values, columns, false)

/** The rows several policies let in, as Postgres combines them: any permissive one, and every restrictive one. */
export const combinedCondition = (permissive: Built[], restrictive: Built[]): Built => joined([joined(permissive, 'or'), ...restrictive], 'and')
