import { walkTree, type LayoutNode } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'

/** The names of the shell's own actions its trees place, `<Action name>` on no resource, such as in a `Menu`. */
export const placedActions = (trees: ReadonlyArray<{ tree: LayoutNode }>): Set<string> => {
  const names = new Set<string>()
  for (const { tree } of trees) {
    walkTree(tree, (node) => {
      if (!node.custom && node.type === 'Action' && node.props.resource === undefined) names.add(String(node.props.name))
    })
  }
  return names
}

/** The shell's actions the top bar draws as buttons of their own: those no tree of it places. */
export const barActions = (actions: readonly ActionModel[], trees: ReadonlyArray<{ tree: LayoutNode }>) => {
  const placed = placedActions(trees)
  return actions.filter((action) => !placed.has(action.name))
}
