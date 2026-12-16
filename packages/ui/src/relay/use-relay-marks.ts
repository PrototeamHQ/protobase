import type { NavRecentModel, ViewModel } from '@protobase/schema'
import type { NavRecord, RecordMark } from '../app-shell/nav'
import { relayMark } from './relay-mark'
import { useTypingChannels } from './relay-context'
import { useMutedRecords } from './use-muted-records'
import { useUnreadCounts } from './use-unread-counts'
import { useUnreadMarks } from './use-unread-rows'

const conversationOf = (view: ViewModel) => (view.record && 'conversation' in view.record ? view.record.conversation : undefined)

/**
 * The sidebar's marks of a group's records from the relay, as its `nav.recent` asks: bold with the count of unread
 * messages (`unread`), or, for a conversation with `unreads`, bold while unread with the count of its mentions, and
 * "typing…" while someone else types in it (`typing`), but in the one open. A record the reader muted by the page's
 * `notifications` is drawn dimmed and never bold, with its count of mentions alone. Undefined for a group that asks for
 * neither.
 */
export const relayMarks = (view: ViewModel, recent: NavRecentModel) => {
  if (!recent.typing && !recent.unread) return
  const page = recent.unread ? conversationOf(view) : undefined
  return (records: readonly NavRecord[]): Record<string, RecordMark> | undefined => {
    const typing = useTypingChannels()
    // With `unreads`, the reader's own marks, followed live; else the unread messages, counted
    const kept = useUnreadMarks(page)
    const keys = records.map((record) => record.id)
    const unread = useUnreadCounts(view.resource, page?.unreads ? undefined : page, keys)
    const muted = useMutedRecords(page, keys)
    const marks: Record<string, RecordMark> = {}
    for (const record of records) {
      // The open conversation's own line says who types there, so its row does not.
      const typed = recent.typing === true && !record.active && typing.has(`${view.resource}/${record.id}`)
      const mark = relayMark({ kept: kept?.[record.id], counted: unread?.[record.id], active: record.active, muted: muted.has(record.id), typed })
      if (mark) marks[record.id] = mark
    }
    return marks
  }
}

/** Two marks hooks as one: the second's mark of a record over the first's, field by field. */
export const mergeMarks = (first: ((records: readonly NavRecord[]) => Record<string, RecordMark> | undefined) | undefined, second: ((records: readonly NavRecord[]) => Record<string, RecordMark> | undefined) | undefined) => {
  if (!first || !second) return first ?? second
  return (records: readonly NavRecord[]) => {
    const a = first(records)
    const b = second(records)
    if (!a || !b) return a ?? b
    const merged = { ...a }
    for (const [key, mark] of Object.entries(b)) {
      const label = [a[key]?.label, mark.label].filter(Boolean).join(', ')
      merged[key] = { ...a[key], ...mark, ...(label && { label }) }
    }
    return merged
  }
}
