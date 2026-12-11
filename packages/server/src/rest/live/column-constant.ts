import { exactNumber, integerOf, type Constant } from '../../live/token/change-constant'

/** A column of the table as the catalog has it: its type's name, and whether that type is an enum. */
export type ColumnType = { type: string; enum: boolean }

const integers = new Set(['int2', 'int4', 'int8'])
const numbers = new Set(['numeric', 'float4', 'float8'])
const texts = new Set(['text', 'varchar', 'name'])

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * A value in Postgres' text format as the change stream compares it with a column of `column`'s type, for an ordering
 * comparison when `ordered`; undefined where it would compare differently: an order on text, booleans, uuids or enums,
 * whose order is the database's, a number a JS number cannot hold exactly, or a type it has no form for, such as a date
 * or a timestamp.
 */
export const columnConstant = (column: ColumnType, text: string, ordered: boolean): Constant | undefined => {
  if (integers.has(column.type)) return integerOf(text, ordered)
  if (numbers.has(column.type)) return exactNumber(text)
  if (ordered) return
  if (column.type === 'bool') return text === 'true' || text === 't' ? true : text === 'false' || text === 'f' ? false : undefined
  if (column.type === 'uuid') return uuidPattern.test(text.toLowerCase()) ? text.toLowerCase() : undefined
  if (texts.has(column.type) || column.enum) return text
  return
}
