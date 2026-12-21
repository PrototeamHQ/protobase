import { defaultListPage, listPageProblems, type LayoutNode } from '@protobase/layout'
import type { BlockElementModel, ViewModel } from '@protobase/schema'
import { withoutHiddenSlots, type SlotModels } from './hidden-slots'

// A view's list page is a tree of the list page's blocks under a `ListPage` root. A view without one, or whose
// `ListPage` root has no children, gets the default page once, as the server starts, so /meta serves every list page as a tree. A view's
// own list page is checked then too, its named trees expanded.

// Another root, or a custom one, is kept, so the check refuses it
const isChildless = (tree: BlockElementModel) => tree.type === 'ListPage' && !tree.custom && tree.children.length === 0

/** The views, each with the default list page where it has none of its own or its `ListPage` root is empty. */
export const withDefaultListPages = (views: readonly ViewModel[]): ViewModel[] =>
  views.map((view) => (view.listPage && !isChildless(view.listPage) ? view : { ...view, listPage: { ...(defaultListPage() as BlockElementModel), props: { ...view.listPage?.props } } }))

/** Throws one error listing every problem of the views' list pages. */
export const checkListPages = (views: readonly ViewModel[]) => {
  const problems = views.flatMap((view) => (view.listPage ? listPageProblems(view.listPage as LayoutNode).map((problem) => `View "${view.resource}" listPage: ${problem}`) : []))
  if (problems.length > 0) throw new Error(`The list pages do not fit:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}

/** A view's list page as one caller sees it: each `{{slot}}` of a field they may not read emptied. */
export const withListPage = (view: ViewModel, models: SlotModels): ViewModel =>
  view.listPage ? { ...view, listPage: withoutHiddenSlots(view.listPage as LayoutNode, view.resource, models) as BlockElementModel } : view
