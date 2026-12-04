import type { ReadPlan } from '@protobase/layout'
import type { LayoutItemModel } from '@protobase/schema'
import { layoutItems } from '@protobase/schema/internal'

/**
 * The resources whose records the lists on a record page show: what each block tree's planned reads read, and each
 * related table's records with the join records it goes through.
 */
export const recordPageResources = (layout: readonly LayoutItemModel[]): string[] => {
  const names = layoutItems(layout).flatMap((item) => {
    if (item.kind === 'blocks') return ((item.reads as ReadPlan | undefined)?.reads ?? []).map((read) => read.resource)
    if (item.kind === 'related') return [item.resource, ...(item.through ? [item.through.resource] : [])]
    return []
  })
  return [...new Set(names)]
}
