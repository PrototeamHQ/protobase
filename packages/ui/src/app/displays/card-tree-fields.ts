import { cardTreeFields, parseCondition, walkTree, type LayoutNode } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { addressPlaceholders, hrefPlaceholders } from '@protobase/schema/internal'

// The fields the `when` and the link of each action a card's tree places read of the record, which decide whether its
// button shows and where it goes
const actionFields = (tree: LayoutNode, model: ResourceModel, view: ViewModel | undefined) => {
  const names: string[] = []
  walkTree(tree, (node) => {
    if (node.custom || node.type !== 'Action') return
    const action = view?.actions?.find((entry) => entry.name === node.props.name)
    const parsed = action?.when === undefined ? undefined : parseCondition(action.when)
    if (parsed?.ok) names.push(...parsed.paths.filter((path) => Object.hasOwn(model.fields, path)))
    // A link's href reads the record too, without whose value the button does not show; so does an address's
    const run = action?.run
    if (run?.kind === 'link') names.push(...('href' in run ? hrefPlaceholders(run.href) : addressPlaceholders(run.to)).filter((path) => Object.hasOwn(model.fields, path)))
  })
  return names
}

/**
 * The fields a card's tree (`cardTree`) reads of its record, which the list's one read selects: those its blocks draw
 * and test, and those the conditions and links of the actions it places read.
 */
export const cardTreeReads = (tree: LayoutNode, model: ResourceModel, view: ViewModel | undefined): string[] => [...new Set([...cardTreeFields(tree, model), ...actionFields(tree, model, view)])]
