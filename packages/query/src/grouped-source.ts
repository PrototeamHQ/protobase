import { sql, type RawBuilder } from 'kysely'
import type { CheckedFilter, FieldModel, ResourceModel } from '@protobase/schema'
import { baseQuery } from './base-query'
import { columnRef, tableAlias } from './columns'
import type { Db } from './db'
import { groupedAlias } from './internal-aliases'
import type { Scope } from './scope'
import { shownWhereOf } from './shown-where'

type Grouped = { rows: ReturnType<typeof baseQuery>; column: RawBuilder<unknown> }

/**
 * The rows a grouping by `field` reads, aliased `t`, and the column it groups them by. A lookup field, and one shown on
 * some rows only, is worked out beneath the grouping: its read binds values, such as the caller's tenant, and Postgres
 * takes the same one bound twice, selected and grouped by, for two.
 */
export const groupedSource = (db: Db, model: ResourceModel, field: FieldModel, filter?: CheckedFilter, scope?: Scope): Grouped => {
  const rows = baseQuery(db, model, filter, scope)
  if (!field.lookup && !shownWhereOf(field)) return { rows, column: columnRef(field) }
  const valued = rows.selectAll(tableAlias).select(columnRef(field).as(groupedAlias))
  return { rows: db.selectFrom(valued.as(tableAlias)) as never, column: sql.id(tableAlias, groupedAlias) }
}
