import type { CardTitleProps } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { propsOf } from '../../pages/blocks/block-props'
import { ValueBadge } from '../../value-badge'
import { CardLink } from '../card-link'
import { useCardValues } from './card-values'
import { inCard, type InCardProps } from './in-card'

const CardTitle = ({ card, node, className }: InCardProps) => {
  const { source, badge } = propsOf<CardTitleProps>(node)
  const values = useCardValues(card.model, card.view, card.row)
  const status = badge === undefined ? undefined : card.row.record[badge]
  const title = 'min-w-0 truncate font-medium'
  // The heart sits over the picture, or beside the title, which leaves it room
  return (
    <span className={cn('flex items-start justify-between gap-2', card.favorite && card.picture === undefined && 'pr-8', className)}>
      {card.linkedTitle ? (
        <CardLink model={card.model} row={card.row} className={title}>
          {values.shown(source)}
        </CardLink>
      ) : (
        <span className={title}>{values.shown(source)}</span>
      )}
      {badge !== undefined && status !== null && status !== undefined && (
        <ValueBadge value={status} hints={card.view?.fields[badge]}>
          {values.text(badge)}
        </ValueBadge>
      )}
    </span>
  )
}

/** The card's title line: its title, the card's one link to its record, and its badge at the line's end. */
export const CardTitleBlock = inCard(CardTitle)
