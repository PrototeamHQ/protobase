import type { CardFieldProps } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { Markdown } from '../../../markdown/markdown'
import { isMarkdown } from '../../../markdown/markdown-hint'
import { propsOf } from '../../pages/blocks/block-props'
import { useCardValues } from './card-values'
import { inCard, type InCardProps } from './in-card'

const CardSubtitle = ({ card, node, className }: InCardProps) => {
  const { source } = propsOf<CardFieldProps>(node)
  const values = useCardValues(card.model, card.view, card.row)
  const field = card.model.fields[source]
  const hints = card.view?.fields[source]
  const value = card.row.record[source]
  // A markdown subtitle shows rendered, its links as text inside the card's own link
  const rendered = field && isMarkdown(field, hints) && !values.widget(source) && typeof value === 'string' && value !== ''
  // A text of several lines keeps its first three, line breaks and all, markdown its first three rendered and HTML its text
  const lines = hints?.markdown || hints?.html ? 'line-clamp-3 break-words text-muted-foreground' : hints?.multiline ? 'line-clamp-3 whitespace-pre-line break-words text-muted-foreground' : 'truncate text-muted-foreground'
  return <span className={cn(lines, className)}>{rendered ? <Markdown source={value} inLink /> : values.shown(source)}</span>
}

/** The line under the card's title. */
export const CardSubtitleBlock = inCard(CardSubtitle)
