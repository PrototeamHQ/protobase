import { blockSpecs, propProblems } from './block-specs'
import { linkProblems, textProblems } from './check-structure'
import type { LayoutNode } from './node'
import { label, walkTree } from './walk'

// A view's own list or record page is checked as the server starts, after its named trees are expanded: its root, its
// screen's blocks only inside it, and around them only elements that read nothing of their own, since the page's
// read is the root's. The page itself scrolls, so no element of it scrolls inside (#54).

/** The plain elements a page tree arranges its blocks with. */
const arranging: ReadonlySet<string> = new Set(['Row', 'Column', 'Box', 'Text', 'Link', 'Trans'])

/** Tailwind classes that make an element scroll inside, which a page tree's elements never take. */
const scrollsInside = /(^|\s)(?:[a-z0-9-]+:)*overflow(?:-[xy])?-(?:auto|scroll)(?=\s|$)/

/** What is wrong with a page tree whose root is `root` and whose own blocks are `blocks`, each with where it is. */
export const pageTreeProblems = (tree: LayoutNode, root: string, blocks: ReadonlySet<string>, screen: string): string[] => {
  const problems: string[] = []
  if (tree.custom || tree.type !== root) problems.push(`the root element is ${label(tree)}, it must be <${root}>`)
  walkTree(tree, (node, { path }) => {
    const report = (problem: string) => problems.push(`${path}: ${problem}`)
    if (node.custom) return report(`a ${screen} holds only built-in blocks; ${label(node)} is no built-in block, such as a frame element`)
    if (node.type === root && node !== tree) report(`<${root}> is only allowed as the root`)
    if (!blocks.has(node.type) && !arranging.has(node.type)) return report(`<${node.type}> cannot sit in a ${screen}: it holds the ${screen}'s blocks and ${[...arranging].join(', ')}`)
    propProblems(blockSpecs[node.type]!, node.props, node.children.length).forEach(report)
    // A link holds no link and a text runs inline, as everywhere else
    if (node.type === 'Link') linkProblems(node).forEach(report)
    if (node.type === 'Text') textProblems(node).forEach(report)
    if (typeof node.props.className === 'string' && scrollsInside.test(node.props.className)) report('scrolls inside (overflow-auto or overflow-scroll): the page itself scrolls')
  })
  return problems
}
