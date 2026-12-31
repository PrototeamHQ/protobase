import type { Expression, SqlBool } from 'kysely'
import type { FieldModel } from '@protobase/schema'

// A symbol, so a copy of the field keeps it and a model sent as JSON leaves it out
const shownWhere = Symbol('shown where')

type ShownField = FieldModel & { [shownWhere]?: Expression<SqlBool> }

/**
 * The field as a read shows it on the rows of the table aliased `t` that hold `condition` alone, and empty on every
 * other, in what it returns, filters, sorts and counts alike. The condition is never null.
 */
export const withShownWhere = (field: FieldModel, condition: Expression<SqlBool> | undefined): FieldModel =>
  condition ? ({ ...field, [shownWhere]: condition } as ShownField) : field

export const shownWhereOf = (field: FieldModel) => (field as ShownField)[shownWhere]

/** The field as its table stores it, for a condition that asks for `shownWhereOf` beside it, so an index serves it. */
export const asStored = (field: FieldModel): FieldModel => {
  const { [shownWhere]: _, ...stored } = field as ShownField
  return stored
}
