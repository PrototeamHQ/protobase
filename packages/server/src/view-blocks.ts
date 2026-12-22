import { actionReads, isFrameNode, pruneRecordBlocks, recordBlocksFindings, type CallerAccess, type DialogModel, type Findings, type LayoutNode, type PageCheckInput } from '@protobase/layout'
import type { ActionModel, LayoutItemModel, TabItemModel, ViewModel } from '@protobase/schema'
import { layoutItems } from '@protobase/schema/internal'

// A record page's block trees (`l.blocks`), its focus tree (`.record({ focus: true, tree })`) and its frame
// (`.record({ frame })`) are checked as composed pages are when the server starts, and pruned and planned for each
// caller in /meta, inside the page's own record.

/** What is wrong with the block trees of every view's record page, and the names in them a nearer record shadows; `dialogs` are those the trees' own actions ask in. */
export const recordBlocksOf = (views: readonly ViewModel[], input: PageCheckInput, dialogs: readonly DialogModel[]): Findings => {
  const problems: string[] = []
  const warnings: string[] = []
  for (const view of views) {
    for (const item of layoutItems(view.layout)) {
      if (item.kind !== 'blocks') continue
      const own = item.actions ?? []
      const found = recordBlocksFindings(item.tree as LayoutNode, view.resource, input, { own: own.map((action) => action.name), ownReads: (name) => actionReads(own.filter((action) => action.name === name), dialogs) })
      problems.push(...found.problems.map((problem) => `View "${view.resource}" blocks: ${problem}`))
      warnings.push(...found.warnings.map((warning) => `View "${view.resource}" blocks: ${warning}`))
    }
    if (!view.record || !('tree' in view.record)) continue
    const focus = !('frame' in view.record)
    const where = focus ? 'focus tree' : 'record frame'
    const root = view.record.tree as LayoutNode
    // A record page's frame is one frame element, of the record or of no context
    if (!focus && (!isFrameNode(root) || (root.frame.needs !== 'record' && root.frame.needs !== 'page'))) problems.push(`View "${view.resource}" record frame: <${root.type}> is no frame of a record or a page`)
    const found = recordBlocksFindings(root, view.resource, input, { focus })
    problems.push(...found.problems.map((problem) => `View "${view.resource}" ${where}: ${problem}`))
    warnings.push(...found.warnings.map((warning) => `View "${view.resource}" ${where}: ${warning}`))
  }
  return { problems, warnings }
}

/**
 * Throws one error listing every problem of the views' block trees, and with `strict` every shadowed name too.
 * Returns the warnings of shadowed names otherwise.
 */
export const checkRecordBlocks = (views: readonly ViewModel[], input: PageCheckInput, dialogs: readonly DialogModel[]): string[] => {
  const { problems, warnings } = recordBlocksOf(views, input, dialogs)
  const failing = input.strict ? [...problems, ...warnings] : problems
  if (failing.length > 0) throw new Error(`The record pages' blocks do not match the resources:\n${failing.map((problem) => `  - ${problem}`).join('\n')}`)
  return warnings
}

/**
 * A view's record page as one caller sees it: each block tree pruned to what they may use, with the read plan of what
 * is left, and gone when nothing is, as is a tab left with nothing in it; its focus tree pruned the same way. `served`
 * gives a block tree's own actions the caller may use.
 */
export const withRecordBlocks = (view: ViewModel, access: CallerAccess, served: (actions: readonly ActionModel[], resource: string) => ActionModel[] = () => []): ViewModel => {
  const items = <T extends LayoutItemModel>(list: readonly T[]): T[] =>
    list.flatMap((item): T[] => {
      if (item.kind === 'blocks') {
        // Its own actions the caller may use, which the Actions placing them keep
        const { actions: declared, ...block } = item
        const own = declared ? served(declared, view.resource) : []
        const pruned = pruneRecordBlocks(item.tree as LayoutNode, view.resource, access, own.map((action) => action.name))
        return pruned ? [{ ...block, tree: pruned.tree, reads: pruned.reads, ...(own.length > 0 && { actions: own }) } as T] : []
      }
      if (item.kind === 'tab') {
        const kept = items<TabItemModel>(item.items)
        return kept.length > 0 ? [{ ...item, items: kept }] : []
      }
      return [item]
    })
  const withLayout = layoutItems(view.layout).some((item) => item.kind === 'blocks') ? { ...view, layout: items(view.layout) } : view
  return withFocusTree(withLayout, access)
}

// A focus tree keeps its `FocusPage` for every caller, whatever else of it is left; with its read plan. A record
// page's frame that the caller may not draw, nor its fallback, leaves them the standard page.
const withFocusTree = (view: ViewModel, access: CallerAccess): ViewModel => {
  if (!view.record || !('tree' in view.record)) return view
  const pruned = pruneRecordBlocks(view.record.tree as LayoutNode, view.resource, access)
  if ('frame' in view.record) {
    const { record: _gone, ...rest } = view
    return pruned ? { ...view, record: { ...view.record, tree: pruned.tree, reads: pruned.reads } } : rest
  }
  const tree = pruned?.tree ?? { ...(view.record.tree as LayoutNode), children: [] }
  return { ...view, record: { ...view.record, tree, ...(pruned && { reads: pruned.reads }) } }
}
