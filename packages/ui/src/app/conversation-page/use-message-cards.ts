import { useQueries } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import type { MessageCardsModel } from '@protobase/schema'
import { useClient } from '../../data/api-provider'
import { keys } from '../../data/query-keys'
import { useAdminMeta } from '../meta-gate'
import type { LayoutRecord } from '../pages/record-scope'
import { cardRows, cardsByMessage } from './cards'
import { ofMessagesFilter, readOfMessages } from './conversation-reads'

/**
 * The cards of the messages shown, read with the reader's own access in one batch per page of messages, never one read
 * per message, and read again as the cards' resource changes, as an action on one does: `byMessage` holds each message's
 * cards by its key, and `reading` is true while a page's first read is under way. Without cards, nothing is read.
 */
export const useMessageCards = (cards: MessageCardsModel | undefined, pages: readonly (readonly string[])[]) => {
  const client = useClient()
  const { resources } = useAdminMeta()
  const model = cards && resources[cards.resource]
  const filled = cards && model ? pages.filter((page) => page.length > 0) : []
  const results = useQueries({
    queries: filled.map((page) => ({
      queryKey: keys.cardsOf(cards!.resource, ofMessagesFilter(cards!, page)),
      queryFn: () => readOfMessages(client, cards!, page),
    })),
  })
  const shown = useRef<Record<string, unknown>[]>([])
  const rows = cardRows(filled.map((messages, index) => ({ messages, rows: results[index]?.data })), cards?.field ?? '', shown.current)
  useEffect(() => {
    shown.current = rows
  })
  return { byMessage: cards && model ? cardsByMessage(rows, model, cards) : new Map<string, LayoutRecord[]>(), reading: results.some((result) => result.isPending), error: results.find((result) => result.error)?.error ?? undefined }
}
