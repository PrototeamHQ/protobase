import type { ResourceModel } from '@protobase/schema'
import { frameReadProblemsOf } from './frame-read-problems'
import type { FrameSpec } from './frame-spec'
import type { LayoutNode } from './node'

// The frame without its read `name`: neither read with the page nor in its props, its name kept, so the host gives it no rows
const withoutRead = (node: LayoutNode & { frame: FrameSpec }, name: string): LayoutNode & { frame: FrameSpec } => {
  const reads = Array.isArray(node.reads) ? node.reads : node.reads ? [node.reads] : []
  const kept = reads.filter((read) => read.resource !== name)
  const props = Object.fromEntries(Object.entries(node.props).filter(([prop]) => prop !== name && !prop.startsWith(`${name}.`)))
  const { reads: _reads, ...rest } = node
  return { ...rest, props, ...(kept.length > 0 && { reads: kept }) } as LayoutNode & { frame: FrameSpec }
}

/**
 * A frame element as a caller may see it: left out, with its fallback, when they cannot read one of its reads, a field
 * it names, or what its filter or sort reads, as the frame would draw from rows it does not get; an optional read they
 * cannot read is left empty instead. Its actions stay: the host runs only those the caller's view has. It hears the
 * changes only of the resources they can read.
 */
export const pruneFrame = (given: LayoutNode & { frame: FrameSpec }, models: Record<string, ResourceModel>): LayoutNode | null => {
  const optional = new Set(given.frame.optional ?? [])
  let node = given
  for (const name of given.frame.reads ?? []) {
    if (frameReadProblemsOf(given, models, name).length === 0) continue
    if (!optional.has(name)) return null
    node = withoutRead(node, name)
  }
  const changes = node.frame.changes
  if (!changes || changes.every((name) => models[name])) return node
  const heard = changes.filter((name) => models[name])
  const { changes: _changes, ...frame } = node.frame
  return { ...node, frame: { ...frame, ...(heard.length > 0 && { changes: heard }) } } as LayoutNode
}
