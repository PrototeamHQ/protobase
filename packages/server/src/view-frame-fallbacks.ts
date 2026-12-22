import { Box, pruneTree, resolveFieldPath, type CallerAccess, type LayoutNode } from '@protobase/layout'
import type { BlockElementModel, ViewModel } from '@protobase/schema'
import { fieldRefsIn } from '@protobase/schema/internal'
import { withoutHiddenSlots, type SlotModels } from './hidden-slots'
import { mapFrameSlots } from './view-frame-slots'

// A frame's fallback as one caller sees it: pruned as the record blocks are, in the record a field's frame draws in, and
// with each `{{slot}}` of a field they may not read emptied; gone when nothing of it is left
const prunedFallback = (element: BlockElementModel, access: CallerAccess, all: SlotModels['all'], resource: string, root: string | undefined): BlockElementModel => {
  if (!element.fallback || element.fallback.length === 0) return element
  const { fallback, ...rest } = element
  const kept = pruneTree(Box({ children: fallback as LayoutNode['children'] }), access, root)?.tree
  if (!kept || kept.children.length === 0) return rest
  return { ...rest, fallback: withoutHiddenSlots(kept, root ?? resource, { all, readable: access.models }).children as BlockElementModel['fallback'] }
}

// A frame whose own props reference a field the caller may not read, through a relation or not, as a page's frame there would be, goes
const refsReadable = (element: BlockElementModel, access: CallerAccess, resource: string) =>
  fieldRefsIn(element.props).every((path) => resolveFieldPath(access.models, resource, path).ok)

/**
 * A view's frames of its slots, a list display's and a field's, each with its fallback as one caller sees it, and none
 * whose own props name a field they may not read.
 */
export const withFrameFallbacks = (view: ViewModel, access: CallerAccess, all: SlotModels['all']): ViewModel =>
  mapFrameSlots(view, (element, root) => (refsReadable(element, access, view.resource) ? prunedFallback(element, access, all, view.resource, root) : undefined))
