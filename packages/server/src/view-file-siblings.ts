import type { ResourceModel, ViewModel } from '@protobase/schema'

/**
 * What is wrong with where the view's file fields find their siblings (`r.file.siblings([...])`): on a field that is
 * no file field, or naming a field that is no relation of the resource a list can filter by, which the viewer reads
 * the sibling records by. Empty when each can be read.
 */
export const fileSiblingsErrors = (view: ViewModel, model: ResourceModel) =>
  Object.entries(view.fields).flatMap(([name, hints]) => {
    const fields = hints.siblings
    const field = model.fields[name]
    if (!fields || !field) return []
    if (field.type !== 'file') return [`siblings of "${name}" need a file field, not ${field.type}`]
    return fields.flatMap((shared) => {
      const relation = Object.hasOwn(model.fields, shared) ? model.fields[shared]! : undefined
      if (!relation) return [`siblings of "${name}" name field "${shared}", which ${model.name} does not have`]
      if (relation.type !== 'relation') return [`siblings of "${name}" name "${shared}", which is ${relation.type}, not a relation`]
      return relation.filterable ? [] : [`siblings of "${name}" name "${shared}", which is not filterable, so its records cannot be read by it: mark it .filterable()`]
    })
  })
