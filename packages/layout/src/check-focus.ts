import type { AppAddress, ResourceModel } from '@protobase/schema'
import { addressErrors } from '@protobase/schema/internal'
import type { LayoutNode } from './node'
import type { Scope } from './walk'

type FocusCheck = {
  models: Record<string, ResourceModel>
  actions: (resource: string) => ReadonlySet<string>
  pages?: ReadonlySet<string>
  createPages?: ReadonlySet<string>
}

const unknownField = (model: ResourceModel, prop: string, name: unknown) =>
  typeof name === 'string' && !Object.hasOwn(model.fields, name) ? [`${prop}: "${name}" is no field of ${model.name}`] : []

/**
 * What is wrong with a focus page's bar actions and a search picker against the models: a `FocusActions` names only
 * actions the focus page's record's view declares, and a `SearchPicker` shows fields of its records and links where they
 * can go, its `to`'s `{{field}}`s naming fields of each.
 */
export const focusCheckProblems = (node: LayoutNode, scope: Scope, { models, actions, pages, createPages }: FocusCheck): string[] => {
  if (node.custom) return []
  if (node.type === 'FocusActions') {
    const resource = scope.root
    if (resource === undefined) return []
    return (node.props.names as string[]).filter((name) => !actions(resource).has(name)).map((name) => `no action "${name}" on ${resource}; declare it with view('${resource}').actions(...)`)
  }
  if (node.type !== 'SearchPicker') return []
  const model = models[String(node.props.resource)]
  if (!model) return []
  const to = node.props.to as AppAddress | undefined
  return [
    ...unknownField(model, 'label', node.props.label),
    ...unknownField(model, 'detail', node.props.detail),
    ...(to ? addressErrors(to, { models, source: model, ...(pages && { pages }), ...(createPages && { createPages }) }).map((error) => `to: ${error}`) : []),
  ]
}
