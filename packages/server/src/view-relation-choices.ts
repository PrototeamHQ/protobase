import type { ResourceModel, ViewModel } from '@protobase/schema'
import { addressErrors } from '@protobase/schema/internal'

const formSlot = /^@form\.([^.]+)$/

// A detail line shows a field of the records offered, and never a sensitive one, which a list never carries.
const detailError = (shown: string, target: ResourceModel) => {
  const field = target.fields[shown]
  if (!field) return [`detail names field "${shown}", which ${target.name} does not have`]
  return field.sensitive ? [`detail names sensitive field "${shown}", which a list never carries`] : []
}

/**
 * What is wrong with the view's relation choices: on a field that is no relation, or a filter or order the resource it
 * points at cannot serve (unknown, unfiltered or unsorted fields), or a `{{…}}` slot other than `@form.<field>` of
 * the view's own resource, or a detail field the resource does not have or keeps sensitive. Empty when every picker can
 * offer its choices.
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
    const { detail = [], none, ...list } = choices
    const to = { kind: 'list' as const, resource: field.relation.resource, ...list }
    const target = models[field.relation.resource]
    const detailErrors = target ? detail.flatMap((shown) => detailError(shown, target)) : []
    // Leaving it empty is a choice only where the field may be empty
    const noneErrors = none && !field.nullable ? [`none leaves "${name}" empty, and it cannot be: make it .optional()`] : []
    return [...addressErrors(to, { models, placeholderError }), ...detailErrors, ...noneErrors].map((error) => `choices of "${name}": ${error}`)
  })
