import { createPageFindings, createPageProblems, pruneTree, walkTree, type LayoutNode, type PageCheckInput } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'

/** What a form's layout is checked against: the app's models and functions, and the functions anyone may call. */
export type FormTreeCheck = PageCheckInput & { publicFunctions: ReadonlySet<string> }

const blockNames = (tree: LayoutNode) => {
  const names: string[] = []
  walkTree(tree, (node) => void names.push(node.type))
  return names
}

// The blocks of `tree` that `kept` no longer has, each named once
const lostBlocks = (tree: LayoutNode, kept: LayoutNode | undefined) => {
  const left = kept ? blockNames(kept) : []
  const lost = blockNames(tree).filter((name) => {
    const at = left.indexOf(name)
    if (at === -1) return true
    left.splice(at, 1)
    return false
  })
  return [...new Set(lost)]
}

/**
 * A form's tree as a visitor draws it, and what stops it: what any create form's tree is checked for, and blocks that
 * read or call what a visitor cannot, such as a list of records, which would leave a hole in the form.
 */
export const visitorTree = (tree: LayoutNode, view: ViewModel, model: ResourceModel, check: FormTreeCheck): { tree: LayoutNode; problems: string[] } => {
  const structure = createPageProblems(tree)
  if (structure.length > 0) return { tree, problems: structure }
  const found = createPageFindings(tree, view, check)
  const findings = [...found.problems, ...(check.strict ? found.warnings : [])]
  const frames: string[] = []
  walkTree(tree, (node) => void (node.custom && frames.push(`<${node.type}> is a frame element, which a public form does not draw`)))
  if (findings.length + frames.length > 0) return { tree, problems: [...findings, ...new Set(frames)] }
  const kept = pruneTree(tree, {
    models: { [model.name]: model },
    permissions: { [model.name]: { create: true, update: false } },
    actions: () => new Set(),
    pages: new Set(),
    functions: (name) => check.publicFunctions.has(name),
  })?.tree
  return { tree: kept ?? tree, problems: lostBlocks(tree, kept).map((name) => `<${name}> shows or does what a visitor may not, such as reading records or calling a function that is not public`) }
}
