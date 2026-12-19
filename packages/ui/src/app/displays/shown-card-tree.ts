import { defaultCardTree, walkTree, type LayoutNode } from '@protobase/layout'
import type { ListDisplayModel, ResourceModel, ViewModel } from '@protobase/schema'
import { recordTitleField } from '../../live/model-helpers'

type CardsDisplayModel = Extract<ListDisplayModel, { kind: 'cards' }>

/**
 * The tree a card draws: the display's own, which the server serves, its default one there too, or the default tree of
 * the slots of a display the app makes itself, such as the phone's rows, a map's card without a cards display or a
 * dot's card; none with a `card` component.
 */
export const shownCardTree = (model: ResourceModel, view: ViewModel | undefined, display: CardsDisplayModel): LayoutNode | undefined => {
  if (display.card !== undefined) return
  return (display.cardTree as LayoutNode | undefined) ?? defaultCardTree({ ...display, title: display.title ?? recordTitleField(model, view) })
}

/** Whether the tree places a block of `type`, such as `CardPicture`. */
export const placesBlock = (tree: LayoutNode, type: string) => {
  let found = false
  walkTree(tree, (node) => {
    if (!node.custom && node.type === type) found = true
  })
  return found
}

/** Whether a card shows a picture: its tree places one, and its display names its `image` or `photos`. */
export const showsPicture = (display: CardsDisplayModel, tree: LayoutNode | undefined) =>
  tree !== undefined && placesBlock(tree, 'CardPicture') && (display.image !== undefined || display.photos !== undefined)
