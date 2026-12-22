import { isRecordCondition, type LayoutItemModel, type ResourceModel } from '@protobase/schema'
import { commentsQuery } from '../comments/use-record-comments'
import { groupOpen } from '../group-open'
import { whenShown } from '../record-mode/record-mode'
import { historyQuery } from '../history/use-record-history'
import { blockPages, type BlockQuery } from '../pages/block-query'
import { shownTab, splitTabs } from '../record-tabs'
import { relatedCountQueries, relatedQueries, type RecordReader } from './related-queries'

/** What of the record page the address shows: its key, its tab, by title or by a parameter the view names, and the groups it opened. */
export type RecordShown = { recordKey: string; tab?: string; params?: Readonly<Record<string, string>>; open?: readonly string[] }

// A related section waits for the record when it matches a field of it (`from`), and lines load once the record has
const tiedToKey = (item: LayoutItemModel) => item.kind === 'related' && item.from === undefined && !item.lines

/**
 * The queries of a record page's related sections, history and comments, which it starts with the record's own read
 * rather than once the record is drawn: those the shown tab and the open groups draw, and the counts a closed group
 * shows. Each is its section's own query, so the section finds it running or answered. A section that matches a
 * field of the record, rather than its key, still reads once the record has loaded, and so does one the read view does
 * not show, or shows only while a condition on the record holds.
 */
export const recordPageQueries = (reader: RecordReader, model: ResourceModel, layout: LayoutItemModel[], { recordKey, tab, params, open }: RecordShown): BlockQuery[] => {
  const { before, tabs, after } = splitTabs(layout)
  // The tabs show by their own `when`, as the page draws them: one shown only on the form is not among them, and while a
  // tab waits on a condition of the record, which tab shows is not known yet, so no tab's reads start early
  const drawn = tabs.filter((each) => isRecordCondition(each.when) || whenShown(each.when, false))
  const chosen = drawn.some((each) => isRecordCondition(each.when)) ? undefined : shownTab(drawn, { ...(tab !== undefined && { tab }), ...(params && { params }) })
  const shown = [...before, ...(chosen?.items ?? []), ...after]
  const queries = (item: LayoutItemModel): BlockQuery[] => {
    // An item the page opens without, one shown only on the form or one whose record condition is not known yet, starts
    // nothing: it reads by itself once it draws
    const when = item.kind === 'tab' ? undefined : item.when
    if (isRecordCondition(when) || !whenShown(when, false)) return []
    if (item.kind === 'group') {
      if (groupOpen(item, open, () => false)) return item.items.flatMap(queries)
      return item.count ? item.items.flatMap((inner) => (inner.kind === 'related' && tiedToKey(inner) ? relatedCountQueries(reader, inner, recordKey) : [])) : []
    }
    if (item.kind === 'related') return tiedToKey(item) ? relatedQueries(reader, item, recordKey) : []
    if (item.kind === 'history') return [blockPages(historyQuery(reader.client, model.name, recordKey, item.limit ?? 10))]
    if (item.kind === 'comments') return [blockPages(commentsQuery(reader.client, model.name, recordKey))]
    return []
  }
  return shown.flatMap(queries)
}
