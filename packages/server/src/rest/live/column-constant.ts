import { exactNumber, integerOf, type Constant } from '../../live/token/change-constant'

/**
 * A column of the table as the catalog has it: its type's name, whether that type is an enum, and whether its collation
 * is nondeterministic, such as a case-insensitive one, under which texts that differ in bytes can be equal.
 */
export type ColumnType = { type: string; enum: boolean; nondeterministic?: true }

const integers = new Set(['int2', 'int4', 'int8'])
// Not float4: Postgres compares it with a constant as float8, so a row's 0.1 is no longer the constant's 0.1.
const numbers = new Set(['numeric', 'float8'])
const texts = new Set(['text', 'varchar', 'name'])

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * A value in Postgres' text format as the change stream compares it with a column of `column`'s type, for an ordering
 * comparison when `ordered`; undefined where it would compare differently: an order on text, booleans, uuids or enums,
 * whose order is the database's, text under a nondeterministic collation, which the change stream compares by its bytes,
 * a number a JS number cannot hold exactly, or a type it has no form for, such as a date, a timestamp or a float4.
 */
export const columnConstant = (column: ColumnType, text: string, ordered: boolean): Constant | undefined => {
  if (integers.has(column.type)) return integerOf(text, ordered)
  if (numbers.has(column.type)) return exactNumber(text)
  if (ordered) return
  if (column.type === 'bool') return text === 'true' || text === 't' ? true : text === 'false' || text === 'f' ? false : undefined
  if (column.type === 'uuid') return uuidPattern.test(text.toLowerCase()) ? text.toLowerCase() : undefined
  if (column.nondeterministic) return
  if (texts.has(column.type) || column.enum) return text
  return
}
