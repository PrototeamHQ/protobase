import type { ResourceModel } from '@protobase/schema'
import type { ForeignKey } from './blocking-constraints'

/**
 * What can refuse a delete of a resource's records: the relations whose records point at them, by the resource and its
 * filterable field the caller lists them with, and `unseen` when a foreign key points at them from records the caller
 * cannot follow that way (a table no resource they list reads, a field they cannot filter by, a key over several columns).
 */
export type DeleteBlockers = { pointing: Array<{ resource: string; field: string }>; unseen?: true }

/** A resource as the caller sees it: its model without the fields they cannot read, and whether they may list it. */
export type SeenResource = { model: ResourceModel; list: boolean }

// Whether `model` reads the table: a model without a schema reads only the table its bare name finds on the search path
const reads = (model: ResourceModel, { schema, table, visible }: { schema: string; table: string; visible: boolean }) =>
  model.table.name === table && (model.table.schema === undefined ? visible : model.table.schema === schema)

// The single column of the key the records are addressed by, when it is one
const keyColumn = (model: ResourceModel) => (model.primaryKey.length === 1 ? model.fields[model.primaryKey[0]!]?.column : undefined)

// The resource and field the caller lists the rows of `key` with, filtered by the key of the record they point at
const followed = (key: ForeignKey, target: ResourceModel, seen: SeenResource[]) => {
  const column = keyColumn(target)
  if (column === undefined || key.columns.length !== 1 || key.referenced.columns.length !== 1 || key.referenced.columns[0] !== column) return
  for (const { model, list } of seen) {
    if (!list || !reads(model, key)) continue
    const field = Object.values(model.fields).find((candidate) => candidate.column === key.columns[0] && candidate.filterable && !candidate.lookup)
    if (field) return { resource: model.name, field: field.name }
  }
  return
}

/**
 * For each resource in `deletable`, what can refuse a delete of its records (`DeleteBlockers`), from the database's
 * blocking foreign keys `keys` and the resources the caller sees, `seen`; resources nothing points at are left out.
 */
export const deleteBlockers = (keys: ForeignKey[], deletable: ResourceModel[], seen: SeenResource[]): Record<string, DeleteBlockers> => {
  const found: Record<string, DeleteBlockers> = {}
  for (const target of deletable) {
    const pointing = keys.filter(({ referenced }) => reads(target, referenced))
    if (pointing.length === 0) continue
    const relations = pointing.map((key) => followed(key, target, seen))
    const unseen = relations.some((relation) => relation === undefined)
    found[target.name] = { pointing: relations.filter((relation) => relation !== undefined), ...(unseen && { unseen: true as const }) }
  }
  return found
}
