import type { ChatAuthor } from '../../chat'
import { chatDayLabel, sameChatDay } from '../../chat/chat-day'
import { mergeByTime, type TimedList } from '../conversation/merge-by-time'
import { authorOf, type MessageRow } from '../conversation/thread-items'
import type { ToolCall } from '../conversation/tool-calls'

type Row = Record<string, unknown>

/** How long after a message the same author's next one still joins it, so a quick run of messages reads as one. */
export const groupWindowMs = 5 * 60_000

export type MessageFields = { key: (row: Row) => string; sender: string }

/**
 * One line of a conversation: a day's divider, the "New messages" line, a tool call, or a message under its author,
 * `continued` when it follows the same author's message of a moment ago, so it leaves out their avatar, name and time.
 */
export type ConversationRow =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'new'; key: string }
  | { kind: 'message'; key: string; row: Row; author: ChatAuthor; time: string | undefined; continued: boolean }
  | ToolCall

/**
 * The messages and the tool calls between them, both read newest first, as one list newest first; a call shows after a
 * message sent at the same time. Calls older than the oldest loaded message wait for the earlier messages. A message
 * never waits for earlier calls, however many came after it, so none is counted as read without having been shown.
 */
export const withCalls = (messages: TimedList<MessageRow>, calls: ToolCall[]) => mergeByTime({ items: calls, more: false }, messages)

/**
 * The messages and tool calls, oldest first, as the conversation's lines: a day divider above each day's first, the "New
 * messages" line above the message keyed `newLineAbove`, and each message grouped with the one before it when the same
 * author sent both within `groupWindowMs` on the same day, with no line between.
 */
export const conversationRows = (oldestFirst: readonly (MessageRow | ToolCall)[], { key, sender }: MessageFields, newLineAbove?: string, now = Date.now()): ConversationRow[] =>
  oldestFirst.flatMap((entry, index): ConversationRow[] => {
    const previous = oldestFirst[index - 1]
    const sent = entry.time
    const before = previous?.time
    const newDay = sent !== undefined && (before === undefined || !sameChatDay(before, sent))
    const day = newDay ? [{ kind: 'day' as const, key: `day:${entry.kind === 'call' ? entry.key : key(entry.row)}`, label: chatDayLabel(sent, now) }] : []
    if (entry.kind === 'call') return [...day, entry]
    const { row } = entry
    const isNew = key(row) === newLineAbove
    const soon = sent !== undefined && before !== undefined && Date.parse(sent) - Date.parse(before) < groupWindowMs
    const author = authorOf(row[sender])
    const continued = !newDay && !isNew && soon && previous?.kind === 'message' && authorOf(previous.row[sender]).id === author.id
    return [
      ...day,
      ...(isNew ? [{ kind: 'new' as const, key: `new:${key(row)}` }] : []),
      { kind: 'message', key: key(row), row, author, time: sent, continued },
    ]
  })

const keysOf = (rows: Row[], key: (row: Row) => string) => rows.map((row) => Number(key(row)))

/**
 * The key of the message the "New messages" line goes above: the first after `lastRead`, the key of the newest message
 * the reader read, by someone other than `me`; none when none is unread. When earlier messages are not loaded and the
 * lowest loaded key is past `lastRead`, the first unread one may be among those, so there is no line rather than one in
 * the wrong place.
 */
export const firstUnreadKey = (oldestFirst: Row[], { key, sender }: MessageFields, lastRead: number, me: string, hasEarlier: boolean) => {
  if (hasEarlier && Math.min(...keysOf(oldestFirst, key)) > lastRead) return
  const found = oldestFirst.find((row) => Number(key(row)) > lastRead && authorOf(row[sender]).id !== me)
  return found && key(found)
}

/** The highest key among the messages, the one reading them all reads to, whatever order their times put them in. */
export const highestKey = (rows: Row[], key: (row: Row) => string) => (rows.length === 0 ? undefined : Math.max(...keysOf(rows, key)))
