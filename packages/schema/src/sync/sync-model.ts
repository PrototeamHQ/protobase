import { canConvert } from '../convert/convert-cell'
import type { FieldModel, ResourceModel } from '../model'
import type { SyncDefinition, SyncModel, SyncRule } from './sync-types'

// A path is written where it is read; what a function made or a relation holds goes back only as the rule says.
const goesBack = (rule: SyncRule) => {
  if (typeof rule !== 'object') return typeof rule === 'string'
  return rule.to !== undefined || (typeof rule.from === 'string' && rule.matchBy === undefined)
}

export const syncModel = ({ source, key, map, push }: SyncDefinition, fields: ResourceModel['fields']): SyncModel => ({
  source: source.name,
  label: source.label,
  key: key.into,
  fields: Object.keys(map),
  pushed: push ? Object.entries(map).flatMap(([name, rule]) => (goesBack(rule) && !fields[name]?.readOnly ? [name] : [])) : [],
  creates: push?.create !== undefined,
})

// Why a value of the source cannot be kept in the field.
const valueProblem = (field: FieldModel) => {
  if (!canConvert(field)) return `is a ${field.type} field: a sync cannot fill one`
  if (field.relation && field.relation.columns.length > 1) return 'is a relation of several columns: a sync cannot fill one'
  if (field.sensitive || field.formula !== undefined || field.rollup) return 'is sensitive or computed'
  return
}

const keyProblem = (model: ResourceModel, name: string) => {
  const field = model.fields[name]
  if (!field) return `keeps the source's id in "${name}", which is not a field`
  if (!field.readOnly) return `keeps the source's id in "${name}", which must be readOnly(), as Protobase writes it`
  if (model.primaryKey.includes(name)) return `keeps the source's id in "${name}", which is the key`
  if (model.softDelete === name) return `keeps the source's id in "${name}", which says when a record was deleted`
  const problem = valueProblem(field)
  return problem && `keeps the source's id in "${name}", which ${problem}`
}

const fieldProblem = ({ fields, primaryKey }: ResourceModel, name: string, rule: SyncRule, { key, pushed }: SyncModel) => {
  const field = fields[name]
  if (!field) return `fills "${name}", which is not a field`
  if (primaryKey.includes(name)) return `fills "${name}", which is the key`
  if (name === key) return `fills "${name}", which already keeps the source's id`
  const problem = valueProblem(field)
  if (problem) return `fills "${name}", which ${problem}`
  if (!field.readOnly && !pushed.includes(name)) return `fills "${name}", which must be readOnly(), as a change made here would not reach the source`
  if (typeof rule === 'object' && rule.matchBy !== undefined && !field.relation) return `finds "${name}" by "${rule.matchBy}", but it is no relation`
  return
}

export const syncProblems = (model: ResourceModel, sync: SyncDefinition | undefined) => {
  if (!sync) return []
  const problems = [
    keyProblem(model, sync.key.into),
    model.primaryKey.length === 1 ? undefined : 'needs a key of one field',
    ...Object.entries(sync.map).map(([name, rule]) => fieldProblem(model, name, rule, model.sync!)),
  ]
  return problems.flatMap((problem) => (problem === undefined ? [] : [`sync with "${sync.source.name}" ${problem}`]))
}
