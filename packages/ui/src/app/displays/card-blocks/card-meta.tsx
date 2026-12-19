import type { ReactNode } from 'react'
import type { CardFieldsProps } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { propsOf } from '../../pages/blocks/block-props'
import { namedIcon } from '../../named-icon'
import { IconMark } from '../../../primitives/icon-mark'
import { ValueBadge } from '../../value-badge'
import { filledMeta } from '../list-displays'
import { useCardValues } from './card-values'
import { inCard, type InCardProps } from './in-card'

// A meta field's value after the icon its view names; a boolean the view shows as an icon is that icon alone, named by its label.
const MetaValue = ({ icon, iconLabel, children }: { icon: string | undefined; iconLabel?: string; children: ReactNode }) => {
  const Icon = namedIcon(icon)
  if (Icon && iconLabel !== undefined) {
    return (
      <dd className="flex items-center">
        <IconMark icon={Icon} label={iconLabel} />
      </dd>
    )
  }
  return (
    <dd className="flex items-center gap-1 tabular-nums">
      {Icon && <Icon className="size-3.5 shrink-0" aria-hidden />}
      {children}
    </dd>
  )
}

const CardMeta = ({ card, node, className }: InCardProps) => {
  const values = useCardValues(card.model, card.view, card.row)
  // A field the view formats as a badge shows as one, unless a field type draws it
  const shown = (name: string) => {
    const hints = card.view?.fields[name]
    const value = card.row.record[name]
    if (hints?.format !== 'badge' || values.widget(name) || value === null || value === undefined || value === '') return values.shown(name)
    return (
      <ValueBadge value={value} hints={hints}>
        {values.text(name)}
      </ValueBadge>
    )
  }
  // A boolean the view shows as an icon, unless a field type draws it, shows as its icon while true and not at all while false
  const iconOnly = (name: string) => card.model.fields[name]?.type === 'boolean' && card.view?.fields[name]?.format === 'icon' && !values.widget(name)
  return (
    <dl className={cn('mt-auto flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-1 text-xs text-muted-foreground', className)}>
      {filledMeta(card.row, propsOf<CardFieldsProps>(node).sources)
        .filter((name) => !iconOnly(name) || card.row.record[name] === true)
        .map((name) => (
          <div key={name} className="flex gap-1">
            <dt className="sr-only">{values.label(name)}</dt>
            <MetaValue icon={card.view?.fields[name]?.icon} iconLabel={iconOnly(name) ? card.view?.fields[name]?.iconLabel : undefined}>
              {shown(name)}
            </MetaValue>
          </div>
        ))}
    </dl>
  )
}

/** Small fields with a value, such as dates, each after its view's icon, at the card's foot. */
export const CardMetaBlock = inCard(CardMeta)
