import type { ResourceModel } from '@protobase/schema'
import { frameReadProblems } from './frame-read-problems'
import type { FrameSpec } from './frame-spec'
import type { LayoutNode } from './node'

/**
 * A frame element as a caller may see it: left out, with its fallback, when they cannot read one of its reads, a field
 * it names, or what its filter or sort reads, as the frame would draw from rows it does not get. Its actions stay: the
 * host runs only those the caller's view has. It hears the changes only of the resources they can read.
 */
export const pruneFrame = (node: LayoutNode & { frame: FrameSpec }, models: Record<string, ResourceModel>): LayoutNode | null => {
  if (frameReadProblems(node, models).length > 0) return null
  const changes = node.frame.changes
  if (!changes || changes.every((name) => models[name])) return node
  const heard = changes.filter((name) => models[name])
  const { changes: _changes, ...frame } = node.frame
  return { ...node, frame: { ...frame, ...(heard.length > 0 && { changes: heard }) } } as LayoutNode
}
