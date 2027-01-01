import type { AppAddress, ConversationPageModel } from '@protobase/schema'
import type { MentionPeopleSearch } from '../../mentions'
import { useMembers } from '../../people/use-members'
import { useAdminMeta, usePermissions } from '../meta-gate'
import type { MessageSetup } from './message-setup'
import { emojiSet } from './reactions'
import { useMessageAttachments } from './use-message-attachments'
import { useMessageCards } from './use-message-cards'
import { useMessageReactions } from './use-message-reactions'
import { useMessageWrites } from './use-message-writes'

type Input = {
  page: ConversationPageModel
  me: string | undefined
  /** The keys of the messages shown, a list per page they were read in, whose reactions, files and cards are read a page at a time. */
  pages: readonly (readonly string[])[]
  threadTo?: (key: string) => AppAddress
  searchPeople?: MentionPeopleSearch
}

/**
 * The `MessageSetup` of the messages shown, with their reactions, files and cards read, the errors of those reads, if any, and
 * `reading`, true while a page's reactions, files or cards are first read.
 */
export const useMessageSetup = ({ page, me, pages, threadTo, searchPeople }: Input) => {
  const { resources } = useAdminMeta()
  const { member } = useMembers()
  const writes = useMessageWrites(page)
  const messagePermissions = usePermissions(page.resource)
  const reactionPermissions = usePermissions(page.reactions?.resource ?? page.resource)
  const reactions = useMessageReactions(page.reactions, pages)
  const files = useMessageAttachments(page.attachments, pages)
  const cards = useMessageCards(page.cards, pages)
  const values = page.reactions ? (resources[page.reactions.resource]?.fields[page.reactions.emoji]?.enumValues ?? []) : []
  const setup: MessageSetup = {
    page,
    me,
    member,
    writes,
    emoji: page.reactions ? emojiSet(page.reactions, values) : [],
    messagePermissions,
    reactionPermissions,
    reactionsOf: (key) => reactions.byMessage.get(key) ?? [],
    attachmentsOf: (key) => files.byMessage.get(key) ?? [],
    cardsOf: (key) => cards.byMessage.get(key) ?? [],
    threadTo,
    searchPeople,
  }
  return { setup, reading: reactions.reading || files.reading || cards.reading, reactionsError: reactions.error, attachmentsError: files.error, cardsError: cards.error }
}
