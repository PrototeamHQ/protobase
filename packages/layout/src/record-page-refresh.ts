import type { ResourceModel } from '@protobase/schema'
import { conditionProblems, conditionReadable } from './check-condition'
import type { LayoutChild, LayoutNode } from './node'
import { walkTree } from './walk'

// A view's own record page may hold a `Refresh` around its blocks, such as `RecordColumns`, so the page reads its record
// and what its main column shows again on a schedule. Its `when` is a condition on the page's record, checked as the
// server starts and trimmed per caller: a caller who cannot read what it names gets the blocks it holds, read once.

type Models = Record<string, ResourceModel>

/** What is wrong with the `when` of each `Refresh` in the record page of `resource`, each with where it is. */
export const recordPageRefreshProblems = (tree: LayoutNode, resource: string, models: Models): string[] => {
  const problems: string[] = []
  walkTree(tree, (node, { path }) => {
    if (node.custom || node.type !== 'Refresh' || typeof node.props.when !== 'string') return
    problems.push(...conditionProblems(node.props.when, resource, models).map((problem) => `${path}: ${problem}`))
  })
  return problems
}

const unreadable = (node: LayoutNode, resource: string, models: Models) =>
  !node.custom && node.type === 'Refresh' && typeof node.props.when === 'string' && !conditionReadable(node.props.when, resource, models)

/**
 * The record page as a caller whose `models` are all they may see gets it: each `Refresh` whose `when` names what they
 * cannot read gives way to the blocks it holds, which they read once.
 */
export const recordPageForCaller = (tree: LayoutNode, resource: string, models: Models): LayoutNode => {
  const keep = (node: LayoutNode): LayoutNode => ({ ...node, children: node.children.flatMap(open) })
  const open = (child: LayoutChild): LayoutChild[] => {
    if (typeof child === 'string') return [child]
    return unreadable(child, resource, models) ? child.children.flatMap(open) : [keep(child)]
  }
  return keep(tree)
}
