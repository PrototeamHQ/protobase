import type { ResourceModel, ViewModel } from '@protobase/schema'
import { addressErrors } from '@protobase/schema/internal'

const formSlot = /^@form\.([^.]+)$/

/**
 * What is wrong with the view's relation choices: on a field that is no relation, or a filter or order the resource it
 * points at cannot serve (unknown, unfiltered or unsorted fields), or a `{{…}}` slot other than `@form.<field>` of
 * the view's own resource. Empty when every picker can offer its choices.
 */
export const relationChoicesErrors = (view: ViewModel, model: ResourceModel, models: Record<string, ResourceModel>) =>
  Object.entries(view.fields).flatMap(([name, hints]) => {
    const choices = hints.choices
    if (!choices) return []
    const field = model.fields[name]
    if (!field) return []
    if (field.type !== 'relation' || !field.relation) return [`choices of "${name}" need a relation field, not ${field.type}`]
    // A slot reads the form being filled in, so it names a field the form has
    const placeholderError = (path: string) => {
      const slot = formSlot.exec(path)?.[1]
      if (slot === undefined) return `"{{${path}}}" is no form value; choices read the form as {{@form.<field>}}`
      return Object.hasOwn(model.fields, slot) ? undefined : `"{{${path}}}" names no field of ${model.name}`
    }
    const to = { kind: 'list' as const, resource: field.relation.resource, ...choices }
    return addressErrors(to, { models, placeholderError }).map((error) => `choices of "${name}": ${error}`)
  })
