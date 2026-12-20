import { recordPageProblems, type LayoutNode } from '@protobase/layout'
import type { ViewModel } from '@protobase/schema'

// A view's record page is a tree of the record page's blocks under a `RecordPage` root, checked as the server starts, its
// named trees expanded. `/meta` does not carry it (`view-access.ts`).

/** Throws one error listing every problem of the views' record pages. */
export const checkRecordPages = (views: readonly ViewModel[]) => {
  const problems = views.flatMap((view) => (view.recordPage ? recordPageProblems(view.recordPage as LayoutNode).map((problem) => `View "${view.resource}" recordPage: ${problem}`) : []))
  if (problems.length > 0) throw new Error(`The record pages do not fit:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}