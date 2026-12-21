import { useLayoutEffect, type ComponentType } from 'react'
import type { LayoutNode } from '@protobase/layout'
import type { BlockProps } from '../../pages/blocks/block-props'
import { useCard, type CardContextValue } from './card-context'

/** What a card block draws with: the card around it, its element and its classes. */
export type InCardProps = { card: CardContextValue; node: LayoutNode; className: string | undefined }

/** A block drawn by `Draw` in the card around it, and nothing outside a card. */
export const inCard = (Draw: ComponentType<InCardProps>) => {
  const CardBlock = ({ node, className }: BlockProps) => {
    const card = useCard()
    // It tells the card it draws, so what the card draws around its tree for it, such as the heart, follows a Show
    const drawn = card?.drawn
    useLayoutEffect(() => drawn?.(node.type), [drawn, node.type])
    return card ? <Draw card={card} node={node} className={className} /> : null
  }
  return CardBlock
}
