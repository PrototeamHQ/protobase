import { defaultRecordPage, recordPageProblems, recordPageRefreshProblems, type LayoutNode } from '@protobase/layout'
import type { BlockElementModel, ResourceModel, ViewModel } from '@protobase/schema'

// A view's standard record page is a tree of the record page's blocks under a `RecordPage` root. A view without one,
// or whose root has no children, gets the default page once, as the server starts, so /meta serves it as a tree. A
// view's own record page is checked then too, its named trees expanded, and the conditions of its `Refresh`es on its
// resource's fields.

const isChildless = (tree: BlockElementModel) => tree.children.length === 0

/** The views, each with the default record page where it has none of its own or its `RecordPage` root is empty. */
export const withDefaultRecordPages = (views: readonly ViewModel[]): ViewModel[] =>
  views.map((view) => (view.recordPage && !isChildless(view.recordPage) ? view : { ...view, recordPage: { ...(defaultRecordPage() as BlockElementModel), props: { ...view.recordPage?.props } } }))

/** Throws one error listing every problem of the views' record pages. */
export const checkRecordPages = (views: readonly ViewModel[], models: Record<string, ResourceModel>) => {
  const problems = views.flatMap((view) => {
    if (!view.recordPage) return []
    const tree = view.recordPage as LayoutNode
    return [...recordPageProblems(tree), ...recordPageRefreshProblems(tree, view.resource, models)].map((problem) => `View "${view.resource}" recordPage: ${problem}`)
  })
  if (problems.length > 0) throw new Error(`The record pages do not fit:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
