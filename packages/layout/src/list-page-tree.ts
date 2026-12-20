import { listPageBlockTypes } from './list-page-blocks'
import type { LayoutNode } from './node'
import { pageTreeProblems } from './page-tree-check'

/** What is wrong with a view's own list page (`view.listPage(tree)`), each with where it is. */
export const listPageProblems = (tree: LayoutNode): string[] => pageTreeProblems(tree, 'ListPage', listPageBlockTypes, 'list page')
