import { pageBatches, type PageBatch } from '@protobase/layout'
import type { ListDisplayModel, ResourceModel, ViewModel } from '@protobase/schema'
import { boardCard } from './board-columns'
import { mapCards } from './list-displays'
import { shownCardTree } from './shown-card-tree'

/**
 * What the cards of a display read beside its rows, once per page of them: the lists and counts of its card's tree, a
 * board's or a map's card's too; none for a display without cards.
 */
export const displayBatches = (model: ResourceModel, view: ViewModel | undefined, display: ListDisplayModel | undefined, resources: Record<string, ResourceModel>): PageBatch[] => {
  if (!display) return []
  const cards = display.kind === 'cards' ? display : display.kind === 'board' ? boardCard(model, view, display) : display.kind === 'map' ? mapCards(view, display) : undefined
  const tree = cards && shownCardTree(model, view, cards)
  return tree ? pageBatches(tree, resources) : []
}
