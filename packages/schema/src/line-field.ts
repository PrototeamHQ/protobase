import type { ResourceModel } from './model'

/**
 * Whether a line of `lines` takes an answer for its field `name`: one of its fields that is read back, without what the
 * lines fill in themselves, which is the key, the tenant, the relation `link` to the record and the order of the rows.
 */
export const isLineField = (lines: ResourceModel, link: string, name: string) =>
  Object.hasOwn(lines.fields, name) && !lines.fields[name]!.writeOnly && name !== link && name !== lines.position?.field && name !== lines.tenant && !lines.primaryKey.includes(name)
