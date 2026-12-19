import type { ResourceModel } from '@protobase/schema'

/**
 * The fields a read of `columns` selects in its statement: each reader field among them swapped for the fields it
 * reads, which have columns; every field when `columns` is undefined.
 */
export const storedColumns = (model: ResourceModel, columns: readonly string[] | undefined) => {
  if (!columns) return
  return [...new Set(columns.flatMap((name) => model.fields[name]?.reader?.reads ?? [name]))]
}

/** The model without its reader fields, as a statement reads it: they have no column. */
export const withoutReaders = (model: ResourceModel): ResourceModel => ({
  ...model,
  fields: Object.fromEntries(Object.entries(model.fields).filter(([, field]) => !field.reader)),
})
