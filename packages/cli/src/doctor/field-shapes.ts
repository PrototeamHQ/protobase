import type { FieldModel, ResourceModel } from '@protobase/schema'
import type { ReadShape } from './read-shape'
import { anyOf, compare, holds, searchFor } from './shape-filters'

// A filterable field may be filtered alone, by `=` on its own; a JSON field by a key's value.
const filterOn = (field: FieldModel) => (field.type === 'json' ? holds(field) : compare(field))

/**
 * What the API takes of a resource from any caller, whatever the views show: a filter on each `.filterable()` field, a
 * sort by each `.sortable()` one, `search("...")` over its search fields, the rows of one tenant, which `.tenant()`
 * names, the rows of a role limited to its own records, which `.owner()` names, and the records whose parent the caller
 * reads, which `.parent(fk, 'read')` names.
 */
export const fieldShapes = (model: ResourceModel): ReadShape[] => {
  const fields = Object.values(model.fields)
  const at = `GET /${model.name}`
  return [
    ...fields.filter((field) => field.sortable).map((field): ReadShape => ({ resource: model.name, request: `${at}?order_by=${field.name} asc`, from: `"${field.name}" is sortable`, query: { sort: [[field.name, 'asc']] } })),
    ...fields.filter((field) => field.filterable).map((field): ReadShape => ({ resource: model.name, request: `${at}?filter=${field.name} = …`, from: `"${field.name}" is filterable`, query: { filter: filterOn(field) } })),
    ...(model.search?.length ? [{ resource: model.name, request: `${at}?filter=search("…")`, from: `the search over ${model.search.join(', ')}`, query: { filter: searchFor } }] : []),
    ...tenantShapes(model),
    ...ownerShapes(model),
    ...parentShapes(model),
    ...linkShapes(model),
  ]
}

const tenantShapes = (model: ResourceModel): ReadShape[] =>
  model.tenant ? [{ resource: model.name, request: `GET /${model.name}`, from: `"${model.tenant}" is the tenant`, query: {} }] : []

// A list under a record reads a link by one side for the keys on the other.
const linkShapes = (model: ResourceModel): ReadShape[] => {
  if (!model.links) return []
  const [first, second] = model.links.map((name) => model.fields[name]!) as [FieldModel, FieldModel]
  const side = (near: FieldModel, far: FieldModel): ReadShape => ({ resource: model.name, request: `GET /${model.name}?filter=${near.name} = …`, from: `it links ${near.name} to ${far.name}`, query: { filter: compare(near), selects: far } })
  return [side(first, second), side(second, first)]
}

// Every read keeps to the records whose parent the caller reads, by the relation `.parent(fk, 'read')` names.
const parentShapes = (model: ResourceModel): ReadShape[] =>
  (model.parents ?? []).filter((parent) => parent.access === 'read').map(({ field }) => ({
    resource: model.name,
    request: `GET /${model.name}`,
    from: `its records keep to the "${field}" parents the caller reads`,
    query: {},
    scope: { parents: [{ field: model.fields[field]! }] },
  }))

const ownerShapes = (model: ResourceModel): ReadShape[] => {
  const owner = model.owner === undefined ? undefined : model.fields[model.owner]
  if (!owner) return []
  return [{ resource: model.name, request: `GET /${model.name} by a role with own capabilities`, from: `"${owner.name}" is the owner`, query: {}, scope: { rowFilter: compare(owner) } }]
}

/** The names of the records a relation points at, which the app reads by their keys. */
export const lookupShapes = (model: ResourceModel, models: Record<string, ResourceModel>): ReadShape[] =>
  Object.values(model.fields).flatMap((field): ReadShape[] => {
    const target = field.relation ? models[field.relation.resource] : undefined
    const key = target?.primaryKey.length === 1 ? target.fields[target.primaryKey[0]!] : undefined
    if (!target || !key) return []
    return [{ resource: target.name, request: `GET /${target.name}?filter=${key.name} in (…)`, from: `the names ${model.name}.${field.name} shows`, query: { filter: anyOf(key) } }]
  })
