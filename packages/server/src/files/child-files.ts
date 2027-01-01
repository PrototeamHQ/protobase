import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ResourceModel } from '@protobase/schema'
import type { Registry } from '../registry'
import type { Row } from '../types'

// The records a resource's own may take along as they are deleted, `on delete cascade`: those that belong to it
// (`.parent()`) and hold files.
const fileChildren = (registry: Registry, parent: ResourceModel) =>
  registry.entries.flatMap(({ model }) => {
    const files = Object.values(model.fields).filter((field) => field.file).map((field) => field.column)
    if (files.length === 0) return []
    return (model.parents ?? [])
      .map(({ field }) => model.fields[field]!)
      .filter((field) => field.relation?.resource === parent.name)
      .map((field) => ({ table: model.table, files, pointsBy: field.column }))
  })

/** Whether deleting a record of `parent` may delete files of other records, which one statement alone would not see. */
export const hasFileChildren = (registry: Registry, parent: ResourceModel) => !parent.softDelete && fileChildren(registry, parent).length > 0

/**
 * The stored values of every file held by the records that belong to `record`, read before it is deleted. Those the
 * database leaves in place keep their files too: the cleanup deletes no file a row still holds.
 */
export const childFiles = async (db: Db, registry: Registry, parent: ResourceModel, record: Row) => {
  if (!hasFileChildren(registry, parent)) return []
  const key = record[parent.primaryKey[0]!]
  const found: unknown[] = []
  for (const { table, files, pointsBy } of fileChildren(registry, parent)) {
    const name = table.schema ? sql.id(table.schema, table.name) : sql.id(table.name)
    const { rows } = await sql<Row>`select ${sql.join(files.map((column) => sql.id(column)))} from ${name} where ${sql.id(pointsBy)} = ${key}`.execute(db)
    found.push(...rows.flatMap((row) => Object.values(row)))
  }
  return found.filter((value): value is string => typeof value === 'string')
}
