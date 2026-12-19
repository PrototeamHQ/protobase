import type { LayoutNode } from './node'
import { pageTreeProblems } from './page-tree-check'
import { recordPageBlockTypes } from './record-page-blocks'
import { walkTree } from './walk'

/**
 * What is wrong with a view's own record page (`view.recordPage(tree)`), each with where it is: as a list page's,
 * and one `RecordMain` at most, which the view emptied of the record's items, so what is left in it is no item.
 */
export const recordPageProblems = (tree: LayoutNode): string[] => {
  const problems = pageTreeProblems(tree, 'RecordPage', recordPageBlockTypes, 'record page')
  let mains = 0
  walkTree(tree, (node, { path }) => {
    if (node.custom || node.type !== 'RecordMain') return
    mains += 1
    if (mains === 2) problems.push(`${path}: a record page has one RecordMain`)
    if (node.children.length > 0) problems.push(`${path}: a RecordMain holds the record's items as their own blocks, such as RecordSection and Related; a named tree cannot stand for one`)
  })
  return problems
}
