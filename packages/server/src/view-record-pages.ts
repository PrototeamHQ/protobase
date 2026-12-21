import { recordPageProblems, treeFindings, type LayoutNode, type PageCheckInput } from '@protobase/layout'
import type { ViewModel } from '@protobase/schema'

// A view's record page is a tree of the record page's blocks under a `RecordPage` root, checked as the server starts, its
// named trees expanded. `/meta` does not carry it (`view-access.ts`).

/**
 * Throws one error listing every problem of the views' record pages: their blocks and, read in the view's record as a
 * record page's blocks are, the fields and paths their texts and conditions name.
 */
export const checkRecordPages = (views: readonly ViewModel[], input: PageCheckInput) => {
  const problems = views.flatMap((view) => {
    if (!view.recordPage) return []
    const tree = view.recordPage as LayoutNode
    const own = recordPageProblems(tree)
    const read = own.length > 0 ? [] : treeFindings(tree, { ...input, root: view.resource }).problems
    return [...own, ...read].map((problem) => `View "${view.resource}" recordPage: ${problem}`)
  })
  if (problems.length > 0) throw new Error(`The record pages do not fit:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}