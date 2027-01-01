import { sql, type Expression, type SqlBool } from 'kysely'
import type { ResourceModel } from '@protobase/schema'
import { columnRef, primaryKeyFields, tableAlias, tableSource } from './columns'
import { readConditions } from './read-conditions'
import type { Scope } from './scope'

/**
 * Whether the row of the table aliased `t` links, by `columns`, to a record of `model` within `scope`, a soft-deleted one
 * included; undefined when the scope keeps no record out. One key read per row, whatever the linked table holds.
 */
export const readableLink = (columns: readonly string[], model: ResourceModel, scope: Scope): Expression<SqlBool> | undefined => {
  const kept = { ...model, softDelete: undefined }
  const conditions = readConditions(kept, { ...scope, fullModel: kept })
  if (conditions.length === 0) return
  const alias = (i: number) => `k${i}`
  const keys = primaryKeyFields(model).map((key, i) => sql`${columnRef(key)} as ${sql.id(alias(i))}`)
  const linked = sql`select ${sql.join(keys)} from ${tableSource(model)} where ${sql.join(conditions, sql` and `)}`
  const same = columns.map((column, i) => sql`${sql.id('l', alias(i))} = ${sql.id(tableAlias, column)}`)
  return sql<SqlBool>`exists (select from (${linked}) as l where ${sql.join(same, sql` and `)})`
}
