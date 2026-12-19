import type { ReactNode } from 'react'
import type { ResourceModel } from '@protobase/schema'
import { cn } from '../../lib/cn'
import { useSeedRecord } from '../record-preview'
import { AppLink } from '../use-app-address'
import type { ListDisplayRow } from './list-displays'

type Props = {
  model: ResourceModel
  row: ListDisplayRow
  className?: string | undefined
  /** Whether it lies over what the card draws instead, as over a component's content, which takes no press of its own. */
  over?: boolean
  children: ReactNode
}

/**
 * A card's one link to its record, stretched over the whole card under what the card draws, so a press anywhere on the
 * card follows it but on the card's own links and buttons, and a screen reader reads the card as one link and the rest
 * as text.
 */
export const CardLink = ({ model, row, className, over = false, children }: Props) => {
  const seedRecord = useSeedRecord(model)
  return (
    <AppLink
      to={{ kind: 'record', resource: model.name, key: row.key }}
      onClick={() => seedRecord(row.record)}
      data-card-link
      className={cn(className, "after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:outline-hidden", !over && 'after:-z-10')}
    >
      {children}
    </AppLink>
  )
}
