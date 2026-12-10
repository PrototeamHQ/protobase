import { fieldsUsedBy } from '../access/resolve'
import { checkEventFilter } from '../events/event-models'
import type { ResourceModel } from '../model'
import type { EffectModel } from './effect-model'

// The fields an effect's `on` names must be captured whole: a sensitive one never is, nor one history ignores.
const onProblems = (model: ResourceModel, effect: EffectModel) =>
  effect.on.flatMap((name) => {
    const field = model.fields[name]
    if (!field) return [`runs on "${name}", which is not a field`]
    if (field.sensitive) return [`runs on "${name}", which is sensitive, and so never captured`]
    if (model.historyIgnore?.includes(name)) return [`runs on "${name}", whose changes history ignores, and so are never captured`]
    if (name === effect.field) return [`runs on "${name}", the field it writes back into, which would run it again`]
    return []
  })

// The handle field is written by Protobase only, and read with the record, so it can be neither the key nor hidden,
// nor a column the database computes.
const fieldProblems = (model: ResourceModel, name: string) => {
  const field = model.fields[name]
  if (!field) return [`is on "${name}", which is not a field`]
  if (!field.readOnly) return [`is on "${name}", which must be readOnly(), as Protobase writes it`]
  if (field.formula !== undefined) return [`is on "${name}", a formula, which the database computes and Protobase cannot write`]
  if (field.sensitive) return [`is on "${name}", which is sensitive, and so never captured`]
  if (model.historyIgnore?.includes(name)) return [`is on "${name}", whose changes history ignores, and so a delete would not get the handle`]
  if (model.primaryKey.includes(name)) return [`is on "${name}", which is the key`]
  return []
}

// The fields `when` reads must be captured, and not the handle, whose write-back would turn ownership over again.
const whenProblems = (model: ResourceModel, effect: EffectModel) => {
  if (effect.when === undefined) return []
  const { filter, problem } = checkEventFilter(model, effect.when)
  if (!filter) return [`has a when that ${problem}`]
  return fieldsUsedBy(filter).flatMap((name) => {
    if (model.historyIgnore?.includes(name)) return [`has a when on "${name}", whose changes history ignores, and so are never captured`]
    if (name === effect.field) return [`has a when on "${name}", the field it writes back into, which would run it again`]
    return []
  })
}

/** What is wrong with a resource's effects on their own; their names across the app are checked once all are known. */
export const effectProblems = (model: ResourceModel) => {
  const effects = model.effects ?? []
  const names = effects.map((effect) => effect.name)
  return effects.flatMap((effect) => {
    const problems = [
      ...(names.indexOf(effect.name) !== names.lastIndexOf(effect.name) ? ['is declared twice'] : []),
      ...onProblems(model, effect),
      ...(effect.field === undefined ? [] : fieldProblems(model, effect.field)),
      ...whenProblems(model, effect),
    ]
    return problems.map((problem) => `effect "${effect.name}" ${problem}`)
  })
}
