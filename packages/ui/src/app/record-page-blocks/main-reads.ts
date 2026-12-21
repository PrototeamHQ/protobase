import type { LayoutNode } from '@protobase/layout'
import type { LayoutItemModel, TabItemModel } from '@protobase/schema'
import { refreshedFunctions, refreshedResources } from '../pages/blocks/refreshed-reads'

/** The resources and functions a record page's main column reads, which a `Refresh` around its `RecordMain` reads again. */
export type MainReads = { resources: readonly string[]; functions: readonly string[] }

type Item = LayoutItemModel | TabItemModel

// The resources one item reads besides the record itself, and the functions its block tree calls
const itemReads = (item: Item): { resources: string[]; functions: string[] } => {
  switch (item.kind) {
    case 'related':
      return { resources: [item.resource, ...(item.through ? [item.through.resource] : [])], functions: [] }
    case 'chart':
    case 'trend':
    case 'thread':
    case 'composer':
      return { resources: [item.resource], functions: [] }
    case 'gallery':
      return { resources: item.photos ? [item.photos.resource] : [], functions: [] }
    case 'group':
    case 'tab':
      return mainReads(item.items)
    case 'blocks':
      return { resources: refreshedResources(item.tree as LayoutNode), functions: refreshedFunctions(item.tree as LayoutNode) }
    default:
      return { resources: [], functions: [] }
  }
}

/** What the record page's items read of other resources and of functions, each once. */
export const mainReads = (items: readonly Item[]): { resources: string[]; functions: string[] } => {
  const reads = items.map(itemReads)
  return { resources: [...new Set(reads.flatMap((read) => read.resources))], functions: [...new Set(reads.flatMap((read) => read.functions))] }
}
