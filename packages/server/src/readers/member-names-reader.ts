import type { FieldModel, ReaderDefinition } from '@protobase/schema'
import { otherMembers } from '@protobase/schema/internal'

/**
 * The built-in reader field naming each record after the members of `field` other than the caller, joined by commas:
 * every name read in one go for the page. Empty while one of them is no member of the caller's organization or has no
 * name, so the record shows its key.
 */
export const memberNamesReader = (field: string): ReaderDefinition => ({
  reads: [field],
  compute: async (records, { caller, memberNames }) => {
    const others = records.map((record) => otherMembers(record[field], caller.id))
    const names = await memberNames([...new Set(others.flat())])
    return others.map((ids) => (ids.length > 0 && ids.every((id) => Object.hasOwn(names, id)) ? ids.map((id) => names[id]).join(', ') : undefined))
  },
})

/** The model of the built-in reader field `name` naming a record after the members of `field`. */
export const memberNamesField = (name: string, field: string): FieldModel => ({
  name,
  column: name,
  type: 'text',
  nullable: true,
  readOnly: true,
  filterable: false,
  sortable: false,
  aliases: [],
  reader: { reads: [field] },
})
