import { cardTreeFields, parseCondition, walkTree, type LayoutNode } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'

// The fields the `when` of each action a card's tree places reads of the record, which decide whether its button shows
const actionFields = (tree: LayoutNode, model: ResourceModel, view: ViewModel | undefined) => {
  const names: string[] = []
  walkTree(tree, (node) => {
    if (node.custom || node.type !== 'Action') return
    const when = view?.actions?.find((action) => action.name === node.props.name)?.when
    const parsed = when === undefined ? undefined : parseCondition(when)
    if (parsed?.ok) names.push(...parsed.paths.filter((path) => Object.hasOwn(model.fields, path)))
  })
  return names
}

/**
 * The fields a card's tree (`cardTree`) reads of its record, which the list's one read selects: those its blocks draw
 * and test, and those the conditions of the actions it places read.
 */
export const cardTreeReads = (tree: LayoutNode, model: ResourceModel, view: ViewModel | undefined): string[] => [...new Set([...cardTreeFields(tree, model), ...actionFields(tree, model, view)])]
