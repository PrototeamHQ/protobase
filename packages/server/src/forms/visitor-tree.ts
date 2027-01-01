import { createPageFindings, createPageProblems, isReaderPath, parseCondition, walkTree, type LayoutNode, type PageCheckInput } from '@protobase/layout'
import type { ViewModel } from '@protobase/schema'

/** What a form's layout is checked against: the app's models and functions, and the functions anyone may call. */
export type FormTreeCheck = PageCheckInput & { publicFunctions: ReadonlySet<string> }

// The blocks a public form may hold: its questions, and what draws from the layout itself. Any other, a new one too, is
// refused until it is known to read no record, write nothing and lead nowhere in the app.
const publicBlocks: ReadonlySet<string> = new Set([
  'CreatePage', 'FieldInput', 'Section', 'Steps', 'Step', 'Show', 'Switch', 'Match', 'Grid', 'Row', 'Column', 'Box', 'Card',
  'Details', 'Summary', 'Text', 'Trans', 'Image', 'ImageOverlay', 'Pin', 'Link', 'Banner', 'CodeBlock', 'CopyButton',
])

const blockProblem = (node: LayoutNode, publicFunctions: ReadonlySet<string>) => {
  if (node.custom) return `<${node.type}> is a frame element, which a public form does not draw`
  if (!publicBlocks.has(node.type)) return `<${node.type}> is no block of a public form, which asks its fields and shows nothing of the app's records; it takes ${[...publicBlocks].filter((name) => name !== 'CreatePage').join(', ')}`
  if (node.type === 'Link' && node.props.to !== undefined) return '<Link> leads into the app, which a visitor may not open; link to a full address with href'
  if (node.type === 'Image' && typeof node.props.function === 'string' && !publicFunctions.has(node.props.function)) return `<Image> draws the answer of "${node.props.function}", a function a visitor may not call: make it public`
  return undefined
}

// The props that hold a condition. The page opens without a session, so one over who reads it never holds
const conditionProps = ['when', 'required', 'disabled']

const readerProblems = (node: LayoutNode) => {
  if (node.custom) return []
  return conditionProps.flatMap((prop) => {
    const condition = node.props[prop]
    const parsed = typeof condition === 'string' ? parseCondition(condition) : undefined
    return parsed?.ok ? parsed.paths.filter(isReaderPath).map((path) => `<${node.type}>: ${prop} reads ${path}, and a public form does not know who fills it in`) : []
  })
}

/** What stops a form's tree: what any create form's tree is checked for, and what a visitor may not see or do. */
export const visitorTreeProblems = (tree: LayoutNode, view: ViewModel, check: FormTreeCheck): string[] => {
  const problems = new Set<string>()
  walkTree(tree, (node) => {
    const problem = blockProblem(node, check.publicFunctions)
    if (problem) problems.add(problem)
    for (const read of readerProblems(node)) problems.add(read)
  })
  if (problems.size > 0) return [...problems]
  const structure = createPageProblems(tree)
  if (structure.length > 0) return structure
  const found = createPageFindings(tree, view, check)
  return [...found.problems, ...(check.strict ? found.warnings : [])]
}
