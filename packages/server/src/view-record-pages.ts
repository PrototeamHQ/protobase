import { defaultRecordPage, recordPageProblems, type LayoutNode } from '@protobase/layout'
import type { BlockElementModel, ViewModel } from '@protobase/schema'

// A view's standard record page is a tree of the record page's blocks under a `RecordPage` root. A view without one,
// or whose root has no children, gets the default page once, as the server starts, so /meta serves it as a tree. A
// view's own record page is checked then too, its named trees expanded.

const isChildless = (tree: BlockElementModel) => tree.children.length === 0

/** The views, each with the default record page where it has none of its own or its `RecordPage` root is empty. */
export const withDefaultRecordPages = (views: readonly ViewModel[]): ViewModel[] =>
  views.map((view) => (view.recordPage && !isChildless(view.recordPage) ? view : { ...view, recordPage: { ...(defaultRecordPage() as BlockElementModel), props: { ...view.recordPage?.props } } }))

/** Throws one error listing every problem of the views' record pages. */
export const checkRecordPages = (views: readonly ViewModel[]) => {
  const problems = views.flatMap((view) => (view.recordPage ? recordPageProblems(view.recordPage as LayoutNode).map((problem) => `View "${view.resource}" recordPage: ${problem}`) : []))
  if (problems.length > 0) throw new Error(`The record pages do not fit:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
