import { useEffect } from 'react'
import type { ConversationPageModel, UnreadsModel } from '@protobase/schema'
import { useAdminMeta } from '../app/meta-gate'
import { useLiveList } from '../data/use-live-list'

/** How many marks and newest messages the sidebar reads at once, one per conversation the reader is in; it reads on to the last. */
export const unreadMarksPageSize = 500

/** How often the sidebar hears of new messages at most, in milliseconds, however busy its conversations are. */
export const latestEvery = 1000

/** How long a hidden tab keeps following the newest messages, in milliseconds; the reader's own marks it always follows. */
export const latestHiddenFor = 60_000

/** A record's unread mark: whether it has a message the reader has not read, and how many since mention them. */
export type UnreadMark = { unread: boolean; mentions: number }

// A message key as an exact integer to compare by, however large, 0 for none or one that is no integer.
const keyNumber = (value: unknown) => {
  const text = String(value ?? 0)
  return /^-?\d+$/.test(text) ? BigInt(text) : 0n
}

// Reads a list's pages on to the last, so a reader in more conversations than a page holds has a mark of each.
const useEveryPage = (list: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }) => {
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])
}

/**
 * The reader's unread marks of the records of a conversation page with `unreads`, by key: from one live query of all
 * their own marks, which every group of the sidebar shares, and, with `latest`, one of the newest messages of the
 * records they read. Undefined without `unreads` and while the marks are read.
 */
export const useUnreadMarks = (page: ConversationPageModel | undefined) => {
  const unreads = page?.unreads
  const latest = unreads?.latest
  const resources = useAdminMeta().resources
  const model = resources[unreads?.resource ?? '']
  const latestModel = resources[latest?.resource ?? '']
  const marks = useLiveList(unreads?.resource ?? '', {
    fields: unreads ? [unreads.field, unreads.lastRead, unreads.mentions] : [],
    pageSize: unreadMarksPageSize,
    enabled: Boolean(unreads && model),
  })
  const newest = useLiveList(latest?.resource ?? '', {
    fields: latest ? [latest.field, latest.message] : [],
    pageSize: unreadMarksPageSize,
    every: latestEvery,
    hiddenFor: latestHiddenFor,
    enabled: Boolean(latest && latestModel),
  })
  useEveryPage(marks)
  useEveryPage(newest)
  if (!unreads || !marks.data) return
  return unreadMarksOf(unreads, marks.items, latest ? newest.items : [])
}

type Row = Record<string, unknown>

/**
 * The marks by record key from the reader's own mark rows and, with `latest`, the newest message rows of the records:
 * unread while the newest message is past the reader's last read one, or, without `latest`, while it has mentions.
 */
export const unreadMarksOf = (unreads: UnreadsModel, marks: readonly Row[], newest: readonly Row[]) => {
  const latest = unreads.latest
  const newestOf: Record<string, bigint> = {}
  for (const row of latest ? newest : []) newestOf[String(row[latest!.field])] = keyNumber(row[latest!.message])
  const out: Record<string, UnreadMark> = {}
  for (const row of marks) {
    if (row[unreads.field] === null || row[unreads.field] === undefined) continue
    const key = String(row[unreads.field])
    const mentions = Number(row[unreads.mentions] ?? 0)
    out[key] = { unread: latest ? (newestOf[key] ?? 0n) > keyNumber(row[unreads.lastRead]) : mentions > 0, mentions }
  }
  return out
}
