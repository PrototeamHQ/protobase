import { useRef, useState } from 'react'
import type { ShownFileProps } from '@protobase/layout'
import type { AppAddress } from '@protobase/schema'
import { valueText } from '@protobase/schema/internal'
import { FocusNotice, FocusSlot } from '../../../../focus-page'
import { viewedField, ViewedFileBody } from '../../../file-viewers/file-viewer-page'
import { viewedFile } from '../../../file-viewers/file-viewer'
import { useAdminMeta } from '../../../meta-gate'
import { useAppAddress } from '../../../use-app-address'
import { ActionRanContext, type ActionRan } from '../../action-ran'
import { useLayoutList } from '../../layout-list'
import { useProjectUi } from '../../project-ui'
import { RecordScope } from '../../record-scope'
import { scopeOf } from '../../use-layout-data'
import { propsOf, type BlockProps } from '../block-props'
import { text } from './messages'
import { followingIndex, isNext, shownIndex } from './shown-order'
import { ShownSwitcher, type ShownEntry } from './shown-switcher'

const shownValue = (value: unknown, labels: Readonly<Record<string, string>> | undefined) => (typeof value === 'string' && labels && Object.hasOwn(labels, value) ? labels[value]! : valueText(value))

/**
 * One record of the list around it at a time, on a focus page: its file field `source` in the viewer for its media
 * type, a switcher in the bar's `mode` zone with a real link to each record, and its children in that record, so an
 * `Action` among them acts on it. The record's address names the one shown (`?item=<key>`), else it is the first where
 * `next` holds, else the first. An action on a record where `next` held when it was first shown moves on to the next
 * one after it where `next` holds, saying so in a notice until the next action; nothing moves when none other is left.
 */
export const ShownFileBlock = ({ node, children }: BlockProps) => {
  const { source, label, detail, next, siblings } = propsOf<ShownFileProps>(node)
  const list = useLayoutList()
  const { address, go } = useAppAddress()
  const { views } = useAdminMeta()
  const ui = useProjectUi()
  const [moved, setMoved] = useState<{ key: string; text: string }>()
  // Whether the record shown was still to do when it was first shown, which an action on it then moves on from
  const firstSeen = useRef<{ key: string; next: boolean }>(undefined)
  const model = list?.model
  if (!model || address?.kind !== 'record' || list.items.length === 0) return null
  const hints = views[model.name]?.fields
  const records = list.items.map((item) => scopeOf(model, item as Record<string, unknown>))
  const rows = records.map((record) => record.record)
  const index = shownIndex(records.map((record) => record.key), rows, address.item, next)
  const shown = records[index]!
  if (firstSeen.current?.key !== shown.key) firstSeen.current = { key: shown.key, next: isNext(next, shown.record) }
  const nameOf = (row: Record<string, unknown>) => (label ? shownValue(row[label], hints?.[label]?.valueLabels) : (viewedFile(row[source])?.name ?? ''))
  const entries: ShownEntry[] = records.map((record) => {
    const described = detail === undefined ? '' : shownValue(record.record[detail], hints?.[detail]?.valueLabels)
    return { key: record.key, name: nameOf(record.record), ...(described !== '' && { detail: described }) }
  })
  const to = (key: string): AppAddress => ({ ...address, item: key })

  const ran: ActionRan = (action, on) => {
    if (!on || on.key !== shown.key) return
    // What it said of the last move is old news once the record shown is acted on
    setMoved(undefined)
    if (!firstSeen.current?.next) return
    const following = followingIndex(rows, index, next)
    if (following === undefined) return
    const target = entries[following]!
    setMoved({ key: target.key, text: text('moved', { action: action.label, done: entries[index]!.name, next: target.name, index: following + 1, count: entries.length }) })
    go(to(target.key), { replace: true })
  }

  // Its own sibling order wins over the view's
  const viewed = viewedField(ui, model, shown.record, source, siblings ? { ...hints?.[source], siblings } : hints?.[source])
  return (
    <ActionRanContext.Provider value={ran}>
      <FocusSlot zone="mode" thumb>
        <ShownSwitcher entries={entries} index={index} to={to} />
      </FocusSlot>
      {moved?.key === shown.key && <FocusNotice level="info">{moved.text}</FocusNotice>}
      <RecordScope value={{ ...shown, ...(list.planned && { planned: list.planned }) }}>
        {children}
        {viewed && <ViewedFileBody key={shown.key} model={model} record={shown.record} viewed={viewed} />}
      </RecordScope>
    </ActionRanContext.Provider>
  )
}
