import type { CardFieldProps } from '@protobase/layout'
import { CodeBlock } from '../../../primitives/code-block'
import { propsOf } from '../../pages/blocks/block-props'
import { filledCode, rawCode } from '../list-displays'
import { useCardValues } from './card-values'
import { inCard, type InCardProps } from './in-card'

const CardCode = ({ card, node }: InCardProps) => {
  const values = useCardValues(card.model, card.view, card.row)
  const name = filledCode(card.row, propsOf<CardFieldProps>(node).source)
  if (name === undefined) return null
  return <CodeBlock>{rawCode(card.model.fields[name], card.row.record[name]) ?? values.text(name)}</CodeBlock>
}

/** A field's value in full as monospaced text that wraps, such as a shell command; nothing while it is empty. */
export const CardCodeBlock = inCard(CardCode)
