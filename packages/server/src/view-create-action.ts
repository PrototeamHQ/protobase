import type { ResourceModel, ViewModel } from '@protobase/schema'
import { createValueErrors, createValueFields } from '@protobase/schema/internal'

/**
 * A create action makes a record of a resource the app has, setting only fields it may be created with, from fields the
 * record has and inputs the action asks for. A view written as data is checked as the builder checks its options.
 */
export const createActionErrors = (view: ViewModel, model: ResourceModel, models: Record<string, ResourceModel>) =>
  view.actions.flatMap(({ name, run, inputs }) => {
    if (run?.kind !== 'create') return []
    const target = Object.hasOwn(models, run.resource) ? models[run.resource] : undefined
    const set = Object.keys(run.values)
    const errors = [
      ...(target ? [] : [`it creates a record of resource "${run.resource}", which the app does not have`]),
      ...(target ? set.filter((field) => !Object.hasOwn(target.fields, field)).map((field) => `it sets field "${field}", which ${target.name} does not have`) : []),
      ...(target ? set.filter((field) => target.fields[field]?.readOnly).map((field) => `it sets "${field}", which is readOnly()`) : []),
      ...createValueFields(run.values).filter((field) => !Object.hasOwn(model.fields, field)).map((field) => `its values name field "${field}", which ${model.name} does not have`),
      ...createValueErrors(run.values, inputs),
    ]
    return errors.map((error) => `action "${name}": ${error}`)
  })
