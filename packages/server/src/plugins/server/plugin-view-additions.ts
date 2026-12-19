import type { ActionModel, FieldViewModel, ResourceModel, ViewModel } from '@protobase/schema'
import { viewActions } from '@protobase/schema/internal'
import type { BuiltInReader } from '../../readers/built-in-readers'
import type { ViewSource } from '../../types'
import { pluggedResource } from './claimed-names'
import type { LabeledContribution } from './server-plugin'

/** The actions and field hints the plugins add to every view of one resource. */
type ViewAdditions = { actions: ActionModel[]; fields: Record<string, FieldViewModel> }

// The additions by resource: each to a resource the app has and has a view of, each field hint to a field it has
const additionsOf = (labeled: readonly LabeledContribution[], models: ReadonlyMap<string, ResourceModel>, viewed: ReadonlySet<string>, readers: Record<string, Record<string, BuiltInReader>>) => {
  const additions = new Map<string, ViewAdditions>()
  const of = (resource: string, label: string, what: string) => {
    const model = pluggedResource(models, resource, label, what)
    if (!viewed.has(resource)) throw new Error(`${label} adds ${what} to the views of "${resource}", which has none`)
    const found = additions.get(resource) ?? { actions: [], fields: {} }
    additions.set(resource, found)
    return { model, found }
  }
  for (const { contribution, label } of labeled) {
    for (const [resource, build] of Object.entries(contribution.actions ?? {})) of(resource, label, 'actions').found.actions.push(...build(viewActions))
    for (const [resource, fields] of Object.entries(contribution.fields ?? {})) {
      const { model, found } = of(resource, label, 'field hints')
      const known = new Set([...Object.keys(model.fields), ...Object.keys(model.lookups ?? {}), ...Object.keys(model.readers ?? {}), ...Object.keys(readers[resource] ?? {})])
      for (const [field, hints] of Object.entries(fields)) {
        if (!known.has(field)) throw new Error(`${label} gives hints for the field "${field}" of "${resource}", which has no such field`)
        found.fields[field] = { ...found.fields[field], ...hints }
      }
    }
  }
  return additions
}

// A view with the plugins' actions after its own, and their field hints under its own, which win
const withAdditions = (view: ViewModel, additions: ViewAdditions | undefined): ViewModel => {
  if (!additions) return view
  const clash = additions.actions.find((action) => view.actions.some((own) => own.name === action.name) || additions.actions.filter((other) => other.name === action.name).length > 1)
  if (clash) throw new Error(`The server plugins add the action "${clash.name}" to a view of "${view.resource}", which already has one of that name; rename one of them`)
  const fields = { ...view.fields }
  for (const [field, hints] of Object.entries(additions.fields)) fields[field] = { ...hints, ...view.fields[field] }
  return { ...view, actions: [...view.actions, ...additions.actions], fields }
}

/** `views` with the actions and field hints the plugins add to each view of a resource. */
export const viewsWithAdditions = (views: readonly ViewSource[], labeled: readonly LabeledContribution[], models: ReadonlyMap<string, ResourceModel>, readers: Record<string, Record<string, BuiltInReader>>): ViewSource[] => {
  const additions = additionsOf(labeled, models, new Set(views.map((view) => view.toModel().resource)), readers)
  if (additions.size === 0) return [...views]
  return views.map((view) => ({
    toModel: () => {
      const model = view.toModel()
      return withAdditions(model, additions.get(model.resource))
    },
  }))
}
