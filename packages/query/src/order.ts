import { sql, type Expression } from 'kysely'
import { columnRef } from './columns'
import type { Direction, SortKey } from './sort'

/**
 * ORDER BY term for a sort key. Nulls follow Postgres defaults (last for asc, first for desc), written out for
 * nullable columns so the seek predicates in seek.ts and the ordering can never drift apart. `column` is where the
 * key's value is read, the field's column unless a query reads it again from a page it selected it in.
 */
export const orderTerm = (key: SortKey, direction: Direction = key.direction, column: Expression<unknown> = columnRef(key.field)) => {
  if (!key.field.nullable) return sql`${column} ${sql.raw(direction)}`
  return sql`${column} ${sql.raw(direction)} nulls ${sql.raw(direction === 'asc' ? 'last' : 'first')}`
}
