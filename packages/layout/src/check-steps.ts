import type { LayoutNode } from './node'
import { walkTree } from './walk'

// A step's name is a segment of the create address, after `new`, so it is written like a page name.
const stepName = /^[a-z][a-zA-Z0-9-]*$/

const isStep = (child: LayoutNode | string): child is LayoutNode => typeof child !== 'string' && !child.custom && child.type === 'Step'

// Problems inside one `Steps`: what it holds, and the names of its steps.
const ownProblems = (steps: LayoutNode): string[] => {
  const problems: string[] = []
  if (steps.children.some((child) => !isStep(child) && !(typeof child === 'string' && child.trim() === ''))) problems.push('holds only <Step> elements')
  const names = steps.children.filter(isStep).map((step) => step.props.name)
  if (names.length === 0) problems.push('holds no <Step>')
  for (const name of names.filter((name) => typeof name === 'string' && !stepName.test(name))) problems.push(`step name "${String(name)}" must start with a lowercase letter and hold only letters, digits and dashes`)
  for (const name of new Set(names.filter((name, index) => names.indexOf(name) !== index))) problems.push(`two steps are named "${String(name)}"`)
  return problems
}

/**
 * Problems with a create page's steps: they take the create address, so a create page holds at most one `Steps`, each
 * `Step` sits directly in it, and every step has a name of its own that fits in an address. A create page's address is
 * the create form's, so it sets no page parameter or tab of its own either.
 */
export const stepsProblems = (tree: LayoutNode): string[] => {
  const problems: string[] = []
  const placed = new Set<LayoutNode>()
  let count = 0
  walkTree(tree, (node, { path }) => {
    if (node.custom) return
    if (node.type === 'Steps') {
      count += 1
      if (count === 2) problems.push(`${path}: a create page holds one <Steps>, as its steps take the create address`)
      for (const child of node.children) if (isStep(child)) placed.add(child)
      ownProblems(node).forEach((problem) => problems.push(`${path}: ${problem}`))
    }
    if (node.type === 'Step' && !placed.has(node)) problems.push(`${path}: <Step> only sits directly in a <Steps>`)
    if (node.type === 'SelectInput' || node.type === 'Tabs') problems.push(`${path}: <${node.type}> sets a page's own address, and a create page's address is the create form's; use <Steps> to split the form`)
    if (typeof node.props.select === 'string') problems.push(`${path}: "select" chooses a row into a page's own address, and a create page's address is the create form's`)
  })
  return problems
}
