import type { MessageCardsModel, ResourceModel } from '@protobase/schema'
import type { LayoutRecord } from '../pages/record-scope'
import { scopeOf } from '../pages/use-layout-data'

type Row = Record<string, unknown>

/** A page of messages by their keys, and the card rows read of them, `undefined` while that read is under way. */
export type CardsRead = { messages: readonly string[]; rows: Row[] | undefined }

/**
 * The card rows of every page. A new message joins its page, which is then read anew; until that read is in, the page
 * keeps the rows `shown` before, so a card, and a dialog open on it, stays in place.
 */
export const cardRows = (reads: readonly CardsRead[], field: string, shown: readonly Row[]) =>
  reads.flatMap(({ messages, rows }) => rows ?? shown.filter((row) => messages.includes(String(row[field]))))

/** Card rows, as the records their buttons act on, by the key of the message each is under, in the order they came. */
export const cardsByMessage = (rows: readonly Row[], model: ResourceModel, cards: MessageCardsModel) => {
  const byMessage = new Map<string, LayoutRecord[]>()
  for (const row of rows) {
    const message = String(row[cards.field])
    byMessage.set(message, [...(byMessage.get(message) ?? []), scopeOf(model, row)])
  }
  return byMessage
}
