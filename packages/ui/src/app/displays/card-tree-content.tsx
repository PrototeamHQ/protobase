import { useMemo } from 'react'
import type { LayoutNode } from '@protobase/layout'
import { RootRecordScope } from '../pages/record-scope'
import { useTreeRenderer } from '../pages/tree-renderer'
import { CardScope, type CardContextValue } from './card-blocks/card-context'
import { BatchedReads } from '../pages/batched-reads'


type Props = { tree: LayoutNode; card: CardContextValue }

/** Whether a card's tree is a `Column`, which stands for the card itself: its children draw in the card, its classes on it. */
export const isCardColumn = (tree: LayoutNode) => !tree.custom && tree.type === 'Column'

/** The classes a card's tree puts on the card: its root `Column`'s. */
export const cardColumnClasses = (tree: LayoutNode) => (isCardColumn(tree) && typeof tree.props.className === 'string' ? tree.props.className : undefined)

/**
 * A card's tree (`cardTree`) drawn for one record of the list, in that record: `@root`, which its bare names read, its
 * relations named as the list's read named them, and the card, which its card blocks draw in. It reads nothing of its
 * own: the list's read selected the fields it reads, and its page's batched reads hold its lists and counts. A root `Column` is the card itself, so its children draw in the
 * card, one under the other; any other root draws in the card as its one child.
 */
export const CardTreeContent = ({ tree, card }: Props) => {
  const { model, row } = card
  const { node: RenderNode, children: RenderChildren } = useTreeRenderer()
  const scope = useMemo(() => ({ model, record: row.record, key: row.key, labels: row.labels }), [model, row.record, row.key, row.labels])
  // A card whose page read none for it draws no lists or counts: they never read by themselves; one whose page reads
  // them waits for them, and one whose read failed says so
  const batched = useMemo(() => ({ reads: row.batched === 'pending' ? undefined : (row.batched ?? {}), blocks: new Set<string>(), only: true }), [row.batched])
  return (
    <CardScope value={card}>
      <BatchedReads value={batched}>
        <RootRecordScope value={scope}>{isCardColumn(tree) ? <RenderChildren node={tree} at="" /> : <RenderNode node={tree} at="" />}</RootRecordScope>
      </BatchedReads>
    </CardScope>
  )
}
