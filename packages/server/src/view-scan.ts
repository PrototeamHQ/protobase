import type { ResourceModel, ViewModel } from '@protobase/schema'

/**
 * What is wrong with the view's fields that scan a code: a text takes the code itself, unless it is sensitive or written
 * as markdown or HTML, and a relation names the filterable text field of the record it points at that holds the code.
 */
export const scanErrors = (view: ViewModel, model: ResourceModel, models: Record<string, ResourceModel>) =>
  Object.entries(view.fields).flatMap(([name, { scan, markdown, html }]) => {
    const field = model.fields[name]
    if (!scan || !field) return []
    const wrong = (problem: string) => [`scan of "${name}" ${problem}`]
    if (field.type === 'text') {
      if (scan.by !== undefined) return wrong('takes the code itself: only a relation names a field with by')
      if (field.sensitive) return wrong('needs a field that is not sensitive')
      return markdown || html ? wrong('needs plain text, not markdown or HTML') : []
    }
    if (field.type !== 'relation' || !field.relation) return wrong(`needs a text or relation field, not ${field.type}`)
    if (scan.by === undefined) return wrong("needs the field that holds the code, such as scan({ by: 'sku' })")
    const target = models[field.relation.resource]
    if (!target) return []
    const held = target.fields[scan.by]
    if (!held) return wrong(`names field "${scan.by}", which ${target.name} does not have`)
    return held.type === 'text' && held.filterable && !held.sensitive ? [] : wrong(`names "${scan.by}" of ${target.name}, which needs to be a filterable text field that is not sensitive`)
  })
