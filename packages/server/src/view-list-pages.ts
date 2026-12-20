import { listPageProblems, type LayoutNode } from '@protobase/layout'
import type { ViewModel } from '@protobase/schema'

// A view's list page is a tree of the list page's blocks under a `ListPage` root, checked as the server starts, its
// named trees expanded. `/meta` does not carry it (`view-access.ts`).

/** Throws one error listing every problem of the views' list pages. */
export const checkListPages = (views: readonly ViewModel[]) => {
  const problems = views.flatMap((view) => (view.listPage ? listPageProblems(view.listPage as LayoutNode).map((problem) => `View "${view.resource}" listPage: ${problem}`) : []))
  if (problems.length > 0) throw new Error(`The list pages do not fit:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}