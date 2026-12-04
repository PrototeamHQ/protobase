import type { AnyField } from '../field'
import type { FieldModel, FilterExpr, ResourceModel } from '../model'
import type { FieldsInput } from '../refs'
import { picksOne } from './lookup'
import { parsePick } from './lookup-pick'

// A file's value is a stored file of the linked record, which a lookup does not read for it yet.
const unsupportedTypes = ['file']

// The parts of a resource that read and write a column of its own table, which a lookup field does not have.
const roles = (model: ResourceModel): Array<[string, readonly (string | undefined)[]]> => [
  ['the key', model.primaryKey],
  ['the tenant', [model.tenant]],
  ['the owner', [model.owner]],
  ['the author', [model.author]],
  ['the soft delete field', [model.softDelete]],
  ['the position', [model.position?.field, model.position?.within]],
  ['a parent', (model.parents ?? []).map((parent) => parent.field)],
  ['a link', model.links ?? []],
  ['an openExisting key', model.openExisting ?? []],
  ['the ETag field', [model.etagFrom]],
  ['searched', model.search ?? []],
]

// This resource's own relation is known now; another resource's, with `from`, once every resource is.
const viaProblems = (model: ResourceModel, field: FieldModel) => {
  const { via, from } = field.lookup!
  if (from !== undefined) return []
  const relation = Object.hasOwn(model.fields, via) ? model.fields[via]! : undefined
  if (!relation?.relation) return [`goes through "${via}", which is not a relation of ${model.name}`]
  return relation.relation.columns.length === 1 ? [] : [`goes through "${via}", a relation of several columns (not implemented)`]
}

// Every `{{name}}` of a filter, those of its `related()` subfilters too
const rowNames = (node: FilterExpr): string[] => {
  switch (node.kind) {
    case 'and':
    case 'or':
      return node.args.flatMap(rowNames)
    case 'not':
      return rowNames(node.arg)
    case 'related':
      return node.filter ? rowNames(node.filter) : []
    case 'compare':
      return node.value.kind === 'row' ? [node.value.field] : []
    default:
      return []
  }
}

// `{{name}}` and `through` read a column of this resource's own table
const ownColumn = (model: ResourceModel, name: string) => Object.hasOwn(model.fields, name) && (model.fields[name]!.relation?.columns.length ?? 1) === 1

// What picks one of many records: the parts only `from` has, its filters and order, and what it cannot do yet
const pickProblems = (model: ResourceModel, field: FieldModel) => {
  const lookup = field.lookup!
  const named = (['through', 'filter', 'prefer', 'sort'] as const).filter((part) => lookup[part] !== undefined)
  if (lookup.from === undefined) return named.map((part) => `has ${part} without from, which only a lookup of another resource's records has`)
  if (!picksOne(lookup)) return []
  const { pick, problems } = parsePick(lookup)
  const rows = [...(pick.filter ? [pick.filter] : []), ...pick.prefer].flatMap(rowNames)
  return [
    ...problems,
    ...(lookup.through !== undefined && !ownColumn(model, lookup.through) ? [`goes through "${lookup.through}", which is not a field of one column of ${model.name}`] : []),
    ...[...new Set(rows)].filter((name) => !ownColumn(model, name)).map((name) => `reads {{${name}}}, which is not a field of one column of ${model.name}`),
    ...(field.filterable ? ['picks one of many records, so it cannot be filterable yet (not implemented)'] : []),
    ...(field.sortable ? ['picks one of many records, so it cannot be sortable yet (not implemented)'] : []),
  ]
}

const fieldProblems = (model: ResourceModel, field: FieldModel, meta: AnyField['meta']) => [
  ...(meta.column !== undefined ? ['cannot have a column(), as it has no column of its own'] : []),
  ...(field.default ? ['cannot have a default'] : []),
  ...(field.sensitive ? ['cannot be sensitive'] : []),
  ...(field.ai ? ['cannot be an AI field'] : []),
  ...(field.rollup || field.formula !== undefined ? ['cannot be a rollup or a formula too'] : []),
  ...(unsupportedTypes.includes(field.type) ? [`is ${field.type}, which a lookup cannot show (not implemented)`] : []),
  ...(field.lookup!.field === '' ? ['names no field'] : []),
  ...roles(model).filter(([, names]) => names.includes(field.name)).map(([role]) => `cannot be ${role}, as it has no column of its own`),
  ...viaProblems(model, field),
  ...pickProblems(model, field),
  ...(field.lookup!.store !== undefined && field.lookup!.store !== 'read' ? [`has store "${String(field.lookup!.store)}"; only "read" is implemented`] : []),
]

/** What is wrong with a resource's lookup fields, as far as the resource alone tells. */
export const lookupProblems = (model: ResourceModel, fields: FieldsInput) =>
  Object.values(model.lookups ?? {}).flatMap((field) =>
    fieldProblems(model, field, fields[field.name]!.meta).map((problem) => `lookup field "${field.name}" ${problem}`))
