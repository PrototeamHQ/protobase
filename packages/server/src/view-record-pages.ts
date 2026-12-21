import { defaultRecordPage, pruneRecordBlocks, recordPageProblems, recordPageRefreshProblems, treeFindings, type CallerAccess, type LayoutNode, type PageCheckInput } from '@protobase/layout'
import type { BlockElementModel, ViewModel } from '@protobase/schema'
import { withoutHiddenSlots, type SlotModels } from './hidden-slots'

// A view's standard record page is a tree of the record page's blocks under a `RecordPage` root. A view without one,
// or whose root has no children, gets the default page once, as the server starts, so /meta serves it as a tree,
// pruned for each caller. A view's own record page is checked then too, its named trees expanded, and the conditions
// of its `Refresh`es on its resource's fields.

const isChildless = (tree: BlockElementModel) => tree.children.length === 0

/** The views, each with the default record page where it has none of its own or its `RecordPage` root is empty. */
export const withDefaultRecordPages = (views: readonly ViewModel[]): ViewModel[] =>
  views.map((view) => (view.recordPage && !isChildless(view.recordPage) ? view : { ...view, recordPage: { ...(defaultRecordPage() as BlockElementModel), props: { ...view.recordPage?.props } } }))

/**
 * Throws one error listing every problem of the views' record pages: their blocks, the conditions of their `Refresh`es
 * and, read in the view's record as a record page's blocks are, the fields and paths their texts and conditions name.
 */
export const checkRecordPages = (views: readonly ViewModel[], input: PageCheckInput) => {
  const problems = views.flatMap((view) => {
    if (!view.recordPage) return []
    const tree = view.recordPage as LayoutNode
    const own = [...recordPageProblems(tree), ...recordPageRefreshProblems(tree, view.resource, input.models)]
    const read = own.length > 0 ? [] : treeFindings(tree, { ...input, root: view.resource }).problems
    return [...own, ...read].map((problem) => `View "${view.resource}" recordPage: ${problem}`)
  })
  if (problems.length > 0) throw new Error(`The record pages do not fit:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
/** A view's record page as one caller sees it: what its blocks name that they may not read is left out, as for the layout. */
export const withRecordPage = (view: ViewModel, access: CallerAccess, all: SlotModels['all']): ViewModel => {
  if (!view.recordPage) return view
  const pruned = pruneRecordBlocks(view.recordPage as LayoutNode, view.resource, access)?.tree
  if (pruned) return { ...view, recordPage: withoutHiddenSlots(pruned, view.resource, { all, readable: access.models }) as BlockElementModel }
  const { recordPage: _, ...rest } = view
  return rest
}
