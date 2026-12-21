import type { CardFieldsProps } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { propsOf } from '../../pages/blocks/block-props'
import { filledMeta } from '../list-displays'
import { useCardValues } from './card-values'
import { inCard, type InCardProps } from './in-card'

const CardFooter = ({ card, node, className }: InCardProps) => {
  const values = useCardValues(card.model, card.view, card.row)
  const footing = filledMeta(card.row, propsOf<CardFieldsProps>(node).sources)
  if (footing.length === 0) return null
  return (
    <span className={cn('truncate text-xs text-muted-foreground', className)}>
      {footing.map((name, index) => (
        <span key={name}>
          {index > 0 && <span aria-hidden> • </span>}
          {values.shown(name)}
        </span>
      ))}
    </span>
  )
}

/** A line of its fields with a value, joined by bullets, such as a place and an agent. */
export const CardFooterBlock = inCard(CardFooter)
