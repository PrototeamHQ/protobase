import type { ConversationPageModel } from '@protobase/schema'
import { useAdminMeta } from '../app/meta-gate'
import { useLiveList } from '../data/use-live-list'

/** How many unread marks the sidebar reads, one per conversation the reader is in. */
export const unreadMarksPageSize = 500

/** A record's unread mark: whether it has a message the reader has not read, and how many of those mention them. */
export type UnreadMark = { unread: boolean; mentions: number }

/**
 * The reader's unread marks of the records of a conversation page with `unreads`, by key, from one live query of all
 * their marks, which every group of the sidebar shares, whatever records it shows. Undefined without `unreads` and
 * while the marks are read.
 */
export const useUnreadMarks = (page: ConversationPageModel | undefined) => {
  const unreads = page?.unreads
  const model = useAdminMeta().resources[unreads?.resource ?? '']
  const list = useLiveList(unreads?.resource ?? '', { fields: model ? Object.keys(model.fields) : [], pageSize: unreadMarksPageSize, enabled: Boolean(unreads && model) })
  if (!unreads || !list.data) return
  const marks: Record<string, UnreadMark> = {}
  for (const row of list.items) {
    if (row[unreads.field] === null || row[unreads.field] === undefined) continue
    marks[String(row[unreads.field])] = { unread: row[unreads.unread] === true, mentions: Number(row[unreads.mentions] ?? 0) }
  }
  return marks
}
