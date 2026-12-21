import type { ResourceModel, ViewModel } from '@protobase/schema'

/**
 * The order a list opens in, as the app opens it: the view's sort, else the primary key's when it is sortable; none
 * otherwise, as the API refuses a sort by a field that is not sortable.
 */
export const defaultOrderBy = (model: ResourceModel, view: ViewModel | undefined) => {
  const sort = view?.list?.sort?.[0]
  if (sort) return `${sort[0]} ${sort[1]}`
  const key = model.primaryKey[0]!
  return model.fields[key]?.sortable ? `${key} asc` : ''
}
