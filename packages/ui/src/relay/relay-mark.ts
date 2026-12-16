import type { RecordMark } from '../app-shell/nav'
import { text } from '../app-shell/messages'
import type { UnreadMark } from './use-unread-rows'

type MarkInput = {
  /** The reader's kept mark of the record, with a conversation page's `unreads`. */
  kept: UnreadMark | undefined
  /** The count of its unread messages, without `unreads`. */
  counted: number | undefined
  /** The record is the one open, which shows everything. */
  active: boolean
  /** The reader muted the record. */
  muted: boolean
  /** Someone else types in it. */
  typed: boolean
}

/**
 * A sidebar record's mark from the relay: bold while unread, with the count of its mentions for a kept mark or of its
 * unread messages for a counted one, and "typing…" while someone types in it. A muted record is never bold, is drawn
 * dimmed, and keeps only a count of mentions; its `strong: false` stays over a bold mark another hook gave it. Undefined
 * for a record with nothing to mark.
 */
export const relayMark = ({ kept, counted, active, muted, typed }: MarkInput): RecordMark | undefined => {
  // A kept mark is unread but in the one open, which shows everything
  const unread = kept ? kept.unread && !active : (counted ?? 0) > 0
  const strong = unread && !muted
  // A kept mark counts mentions, a counted one unread messages, which a muted record leaves out
  const count = kept ? (unread ? kept.mentions : 0) : muted ? 0 : (counted ?? 0)
  if (!strong && !muted && !typed) return
  const label = kept ? text('mentions', { count }) : text('unread', { count })
  return { ...(strong && { strong: true }), ...(muted && { strong: false, muted: true }), ...(count > 0 && { count, label }), ...(typed && { typing: true }) }
}
