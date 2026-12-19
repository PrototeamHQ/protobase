import { blockSpecs, propProblems } from './block-specs'
import { listPageBlockTypes } from './list-page-blocks'
import type { LayoutNode } from './node'
import { label, walkTree } from './walk'

// A view's own list page (`view.listPage(tree)`) is checked as the server starts, after its named trees are expanded:
// a `ListPage` root, the list page's blocks only inside it, and around them only elements that read nothing of their
// own, since the list page's one read is the root's. The page itself scrolls, so no element of it scrolls inside (#54).

/** The plain elements a list page arranges its blocks with. */
const arranging: ReadonlySet<string> = new Set(['Row', 'Column', 'Box', 'Text', 'Link', 'Trans'])

/** Tailwind classes that make an element scroll inside, which a list page's elements never take. */
const scrollsInside = /(^|\s)(?:[a-z0-9-]+:)*overflow(?:-[xy])?-(?:auto|scroll)(?=\s|$)/

/** What is wrong with a list page's tree, each with where it is. */
export const listPageProblems = (tree: LayoutNode): string[] => {
  const problems: string[] = []
  if (tree.custom || tree.type !== 'ListPage') problems.push(`the root element is ${label(tree)}, it must be <ListPage>`)
  walkTree(tree, (node, { path }) => {
    const report = (problem: string) => problems.push(`${path}: ${problem}`)
    if (node.custom) return report(`a list page holds only built-in blocks; ${label(node)} is a custom component`)
    if (node.type === 'ListPage' && node !== tree) report('<ListPage> is only allowed as the root')
    if (!listPageBlockTypes.has(node.type) && !arranging.has(node.type)) return report(`<${node.type}> cannot sit in a list page: it holds the list page's blocks and ${[...arranging].join(', ')}`)
    const spec = blockSpecs[node.type]!
    propProblems(spec, node.props, node.children.length).forEach(report)
    if (typeof node.props.className === 'string' && scrollsInside.test(node.props.className)) report('scrolls inside (overflow-auto or overflow-scroll): the page itself scrolls')
  })
  return problems
}
