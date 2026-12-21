import type { CardFieldsProps } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { isHtml } from '../../../html/html-hint'
import { propsOf } from '../../pages/blocks/block-props'
import { amountParts, filledAmount } from '../list-displays'
import { useCardValues } from './card-values'
import { inCard, type InCardProps } from './in-card'

const CardAmount = ({ card, node, className }: InCardProps) => {
  const values = useCardValues(card.model, card.view, card.row)
  const name = filledAmount(card.row, propsOf<CardFieldsProps>(node).sources)
  const field = name === undefined ? undefined : card.model.fields[name]
  if (name === undefined || !field) return null
  const hints = card.view?.fields[name]
  // A relation's name, HTML's text or a field type's display in bold whole; a number's suffix, such as ` /month`, not
  const whole = card.row.labels[name] !== undefined || isHtml(field, hints) || values.widget(name)
  const parts = whole ? undefined : amountParts(field, card.row.record[name], hints)
  return (
    <span className={cn('truncate tabular-nums text-muted-foreground', className)}>
      {parts ? (
        <>
          <strong className="font-semibold text-foreground">{parts.amount}</strong>
          {parts.suffix}
        </>
      ) : (
        <strong className="font-semibold text-foreground">{values.shown(name)}</strong>
      )}
    </span>
  )
}

/** The first of its fields with a value, in bold, such as a purchase price or else a rent. */
export const CardAmountBlock = inCard(CardAmount)
