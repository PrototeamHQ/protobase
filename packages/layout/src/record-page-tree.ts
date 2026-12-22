import type { LayoutNode } from './node'
import { pageTreeProblems } from './page-tree-check'
import { recordPageBlockTypes } from './record-page-blocks'
import { label, walkTree } from './walk'

// A `Refresh` reads nothing of its own: it reads the record and the page's blocks inside it again on a schedule
const recordPageElements: ReadonlySet<string> = new Set([...recordPageBlockTypes, 'Refresh'])

/**
 * What is wrong with a view's own record page (`view.recordPage(tree)`), each with where it is: as a list page's,
 * with `Refresh` around its blocks, and one `RecordMain` at most, which the view emptied of the record's items, so what is left in it is no item.
 */
export const recordPageProblems = (tree: LayoutNode): string[] => {
  const problems = pageTreeProblems(tree, 'RecordPage', recordPageElements, 'record page')
  let mains = 0
  walkTree(tree, (node, { path }) => {
    if (node.custom || node.type !== 'RecordMain') return
    mains += 1
    if (mains === 2) problems.push(`${path}: a record page has one RecordMain`)
    if (node.children.length > 0) problems.push(`${path}: a RecordMain holds the record's items as their own blocks, such as RecordSection and Related; a named tree cannot stand for one`)
  })
  // The page's edit is saved, and a draft or a refused save said, through these blocks alone, so a page arranged by
  // hand keeps them; a RecordPage with no children is the default page, which holds both
  if (tree.custom || tree.type !== 'RecordPage' || tree.children.length === 0) return problems
  const placed = new Set<string>()
  walkTree(tree, (node) => void (node.custom || placed.add(node.type)))
  for (const [type, why] of [['SaveControls', 'saves the record while it is edited'], ['RecordNotices', "says a kept draft and a refused save"]] as const) {
    if (!placed.has(type)) problems.push(`${label(tree)}: a record page holds a ${type}, which ${why}`)
  }
  return problems
}
