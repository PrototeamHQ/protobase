import type { LayoutNode } from './node'

/** The address parameters a page's root `Page` reads without drawing them (`<Page params>`). */
export const declaredParams = (tree: LayoutNode): string[] =>
  !tree.custom && tree.type === 'Page' && Array.isArray(tree.props.params) ? tree.props.params.filter((name): name is string => typeof name === 'string') : []
