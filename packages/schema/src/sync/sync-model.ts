import type { FieldModel, ResourceModel } from '../model'
import type { SyncDefinition, SyncModel, SyncRule } from './sync-types'

export const syncModel = ({ source, key, map }: SyncDefinition): SyncModel => ({ source: source.name, label: source.label, key: key.into, fields: Object.keys(map) })

const keyProblem = (model: ResourceModel, name: string) => {
  const field = model.fields[name]
  if (!field) return `keeps the source's id in "${name}", which is not a field`
  if (!field.readOnly) return `keeps the source's id in "${name}", which must be readOnly(), as Protobase writes it`
  if (model.primaryKey.includes(name)) return `keeps the source's id in "${name}", which is the key`
  return undefined
}

const fieldProblem = (name: string, field: FieldModel | undefined, rule: SyncRule) => {
  if (!field) return `fills "${name}", which is not a field`
  if (field.sensitive || field.formula !== undefined || field.rollup) return `fills "${name}", which is sensitive or computed`
  if (!field.readOnly) return `fills "${name}", which must be readOnly(), as a change made here would not reach the source`
  if (typeof rule === 'object' && rule.matchBy !== undefined && !field.relation) return `finds "${name}" by "${rule.matchBy}", but it is no relation`
  return undefined
}

export const syncProblems = (model: ResourceModel, sync: SyncDefinition | undefined) => {
  if (!sync) return []
  const problems = [
    keyProblem(model, sync.key.into),
    model.primaryKey.length === 1 ? undefined : 'needs a key of one field',
    ...Object.entries(sync.map).map(([name, rule]) => fieldProblem(name, model.fields[name], rule)),
  ]
  return problems.flatMap((problem) => (problem === undefined ? [] : [`sync with "${sync.source.name}" ${problem}`]))
}
