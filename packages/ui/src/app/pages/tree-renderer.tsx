import { createContext, useContext, type ComponentType } from 'react'
import type { LayoutNode } from '@protobase/layout'

type DrawsTree = ComponentType<{ node: LayoutNode; at?: string }>

/**
 * What draws a layout tree: an element (`RenderNode`), or an element's children without the element itself
 * (`RenderChildren`). A block that draws a tree of its own, such as a card drawing its card tree, takes them from here
 * rather than importing them, as `RenderNode` imports every block.
 */
export type TreeRenderer = { node: DrawsTree; children: DrawsTree }

const TreeRendererContext = createContext<TreeRenderer | undefined>(undefined)

/** Gives what it holds the tree renderer; `RenderNode` gives it to every tree it draws, and the app to all of it. */
export const TreeRendererScope = TreeRendererContext.Provider

/** Whether a tree renderer is given already, so `RenderNode` gives it only around the outermost tree. */
export const useHasTreeRenderer = () => useContext(TreeRendererContext) !== undefined

/** The tree renderer around it. A tree draws only in the app or inside another tree, so outside them it throws. */
export const useTreeRenderer = () => {
  const renderer = useContext(TreeRendererContext)
  if (!renderer) throw new Error('A layout tree draws only inside the app or another tree, which give its renderer')
  return renderer
}
