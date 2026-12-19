import type { ResourceModel } from '../model'

/** The model with its lookup and reader fields among its fields, as a read and a view see them. */
export const withLookups = (model: ResourceModel): ResourceModel => {
  const { lookups, readers, ...rest } = model
  return lookups || readers ? { ...rest, fields: { ...model.fields, ...lookups, ...readers } } : model
}
