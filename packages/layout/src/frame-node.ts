import { frameReadProps, isFrameReadProp, type FrameRead } from './frame-reads'
import type { FrameSpec } from './frame-spec'
import type { LayoutNode } from './node'

/**
 * Makes `node` an element of a frame: it carries the frame's spec, and its props hold the frame's reads beside the
 * app's own, which may not take a read's name.
 */
export const withFrame = (node: LayoutNode, spec: FrameSpec, reads: Record<string, FrameRead> = {}) => {
  const taken = Object.keys(node.props).find((prop) => isFrameReadProp(Object.keys(reads), prop))
  if (taken) throw new Error(`<${node.type} ${taken}> takes the name of one of the frame's reads; give the prop another name`)
  if (node.children.length > 0) throw new Error(`<${node.type}> is a frame, which takes no children; its fallback draws where it does not`)
  node.props = { ...node.props, ...frameReadProps(reads) }
  node.frame = spec
}

/** Whether `node` is a frame element. */
export const isFrameNode = (node: LayoutNode): node is LayoutNode & { frame: FrameSpec } => node.custom === true && node.frame !== undefined

/** A frame element's own props, without those holding its reads: what the frame gets as `props`. */
export const frameOwnProps = (node: LayoutNode & { frame: FrameSpec }) =>
  Object.fromEntries(Object.entries(node.props).filter(([prop]) => !isFrameReadProp(node.frame.reads ?? [], prop)))
