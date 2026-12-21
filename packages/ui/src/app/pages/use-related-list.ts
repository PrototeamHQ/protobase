import { useEffect, useMemo, useState } from 'react'
import { pageBatches, pointerOf, type LayoutNode } from '@protobase/layout'
import type { ResourceModel } from '@protobase/schema'
import { useList } from '../../data/use-list'
import type { LayoutList } from './layout-list'
import type { Planned } from './planned'
import { relatedListOf } from './related-list-of'
import { useAdminMeta } from '../meta-gate'
import { useBatchesOf } from '../../live/use-row-batches'

// The lists and counts inside a list block's records, by their place in the page's tree
const innerBatches = (node: LayoutNode, at: string, resources: Record<string, ResourceModel>) =>
  node.children.flatMap((child, index) => (typeof child === 'string' ? [] : pageBatches(child, resources, pointerOf(at, 'children', index))))

type Request = {
  model: ResourceModel
  /** `undefined` when no record can match, such as when the record around it holds no value to tie the list by. */
  filter: string | undefined
  sort: string
  perPage: number
  /** Whether a button reads the next `perPage` records into the same list. */
  more: boolean
  /** The rows the page's planned read holds for it, which it draws instead of reading them itself. */
  planned?: Planned
  /** The list block and its place in the page's tree, whose lists and counts inside its records the rows it reads itself read in batches. */
  block?: { node: LayoutNode; at: string | undefined }
}

/**
 * The first `perPage` records of `model` a list block reads, from the page's planned read or a read of its own, and
 * with `more` each next page added to the same list. Nothing is read when no record can match. A planned list's next
 * pages are a read of the list's own, from its first page, the planned rows staying on screen meanwhile. The records it
 * reads itself read the lists and counts inside them once for all of them (see `loadPageBatches`), never per record.
 */
export const useRelatedList = ({ model, filter, sort, perPage, more, planned, block }: Request): { read: { isPending: boolean; error: Error | null }; list: LayoutList } => {
  const { resources, views } = useAdminMeta()
  const [expanded, setExpanded] = useState(false)
  const query = useList(model.name, { filter, orderBy: sort, pageSize: perPage, enabled: filter !== undefined && (!planned || expanded) })
  const pages = query.data?.pages.length ?? 0
  const { hasNextPage, isFetchingNextPage, fetchNextPage, error } = query
  // The first click on a planned list reads its first page and then the one after it
  useEffect(() => {
    if (planned && expanded && !error && pages === 1 && hasNextPage && !isFetchingNextPage) void fetchNextPage()
  }, [planned, expanded, error, pages, hasNextPage, isFetchingNextPage, fetchNextPage])
  const own = { pages, items: query.items, hasNextPage, isFetchingNextPage, isPending: query.isPending, error, fetchNextPage }
  const shown = relatedListOf({ model, filter, perPage, more, planned, expanded, expand: () => setExpanded(true), own })
  // The records it read itself, or a batched read gave it, which the page's plan did not, read the lists and counts
  // inside them once for all of them
  const batches = useMemo(() => (block?.at === undefined ? [] : innerBatches(block.node, block.at, resources)), [block?.node, block?.at, resources])
  const reads = useBatchesOf({ resources, views, model, batches, rows: shown.list.planned === true ? undefined : (shown.list.items as Array<Record<string, unknown>>), pageSize: perPage })
  const blocks = useMemo(() => new Set(batches.map((batch) => batch.block)), [batches])
  return reads ? { ...shown, list: { ...shown.list, batched: { reads, blocks } } } : shown
}
