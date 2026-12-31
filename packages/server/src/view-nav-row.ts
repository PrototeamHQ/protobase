import { navRowFindings, pruneNavRow, type CallerAccess, type LayoutNode, type PageCheckInput } from '@protobase/layout'
import type { ViewModel } from '@protobase/schema'
import { navEntries, withNavs } from '@protobase/schema/internal'

// A sidebar row's block tree (`nav.recent.row`) is checked against its resource when the server starts, and pruned for
// each caller in /meta, as a record page's block trees are.

/**
 * Throws one error listing every problem of the views' row trees. A row reads one record and holds no other, so no name
 * in it is shadowed.
 */
export const checkNavRows = (views: readonly ViewModel[], input: PageCheckInput) => {
  const problems = views.flatMap(navEntries).flatMap(({ list, entry }) => {
    const row = entry.nav?.recent?.row
    const at = `View "${entry.resource}"${list === undefined ? '' : ` list "${list}"`} nav.recent.row`
    return row ? navRowFindings(row as LayoutNode, entry.resource, input).problems.map((problem) => `${at}: ${problem}`) : []
  })
  if (problems.length > 0) throw new Error(`The sidebar rows do not match the resources:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}

/** A view's sidebar rows, its named lists' too, as one caller sees them: pruned to what they may read, and gone when nothing is left. */
export const withNavRow = (view: ViewModel, access: CallerAccess): ViewModel =>
  withNavs(view, (nav) => {
    if (!nav.recent?.row) return nav
    const { row, ...rest } = nav.recent
    const pruned = pruneNavRow(row as LayoutNode, view.resource, access)
    return { ...nav, recent: pruned ? { ...rest, row: pruned } : rest }
  })
