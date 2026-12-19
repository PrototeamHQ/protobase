import { defaultListPage } from '@protobase/layout'
import type { BlockElementModel, ViewModel } from '@protobase/schema'

// A view's list page is a tree of the list page's blocks under a `ListPage` root. A view without one, or whose root has
// no children, gets the default page once, as the server starts, so /meta serves every list page as a tree.

const isChildless = (tree: BlockElementModel) => tree.children.length === 0

/** The views, each with the default list page where it has none of its own or its `ListPage` root is empty. */
export const withDefaultListPages = (views: readonly ViewModel[]): ViewModel[] =>
  views.map((view) => (view.listPage && !isChildless(view.listPage) ? view : { ...view, listPage: { ...(defaultListPage() as BlockElementModel), props: { ...view.listPage?.props } } }))
