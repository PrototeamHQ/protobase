import { navRowFindings, pruneNavRow, type CallerAccess, type LayoutNode, type PageCheckInput } from '@protobase/layout'
import type { ViewModel } from '@protobase/schema'

// A sidebar row's block tree (`nav.recent.row`) is checked against its resource when the server starts, and pruned for
// each caller in /meta, as a record page's block trees are.

/**
 * Throws one error listing every problem of the views' row trees. A row reads one record and holds no other, so no name
 * in it is shadowed.
 */
export const checkNavRows = (views: readonly ViewModel[], input: PageCheckInput) => {
  const problems = views.flatMap((view) => {
    const row = view.nav?.recent?.row
    return row ? navRowFindings(row as LayoutNode, view.resource, input).problems.map((problem) => `View "${view.resource}" nav.recent.row: ${problem}`) : []
  })
  if (problems.length > 0) throw new Error(`The sidebar rows do not match the resources:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}

/** A view's sidebar row as one caller sees it: pruned to what they may read, and gone when nothing of it is left. */
export const withNavRow = (view: ViewModel, access: CallerAccess): ViewModel => {
  const recent = view.nav?.recent
  if (!recent?.row) return view
  const { row, ...rest } = recent
  const pruned = pruneNavRow(row as LayoutNode, view.resource, access)
  return { ...view, nav: { ...view.nav, recent: pruned ? { ...rest, row: pruned } : rest } }
}
