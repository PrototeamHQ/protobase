import type { CardFieldsProps } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { Badge } from '../../../primitives/badge'
import { propsOf } from '../../pages/blocks/block-props'
import { text as message } from '../messages'
import { useCardValues } from './card-values'
import { inCard, type InCardProps } from './in-card'

const CardFlags = ({ card, node, className }: InCardProps) => {
  const values = useCardValues(card.model, card.view, card.row)
  const raised = propsOf<CardFieldsProps>(node).sources.filter((name) => card.row.record[name] === true)
  if (raised.length === 0) return null
  return (
    <ul className={cn('flex flex-wrap gap-1', className)} aria-label={message('features')}>
      {raised.map((name) => (
        <li key={name}>
          <Badge dot={false}>{values.label(name)}</Badge>
        </li>
      ))}
    </ul>
  )
}

/** The labels of its boolean fields that are true, as small badges, such as a garden or parking. */
export const CardFlagsBlock = inCard(CardFlags)
