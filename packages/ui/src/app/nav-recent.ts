import type { NavRecord, RecordMark } from '../app-shell'
import type { ReactNode } from 'react'
import { navRowFields, type LayoutNode } from '@protobase/layout'
import { appPath, enumLabel, type NavRecentModel, type ResourceModel, type ViewModel } from '@protobase/schema'
import { defaultRecentLimit, encodeKey, navMarkFields } from '@protobase/schema/internal'
import { recordKey, recordTitleField } from '../live/model-helpers'
import { defaultOrderBy } from './list-order'
import type { MarksHook } from './marks/marks-hook'
import { titleFieldsOf, type RecordTitleOf } from './titles/record-title-of'

/**
 * The list request behind a sidebar group: its filter, order (the list's sort when unset), size, and only the fields it
 * shows, those its derived title, its row tree and its marks read included.
 */
export const recentRequest = (model: ResourceModel, view: ViewModel, recent: NavRecentModel) => ({
  filter: recent.filter ?? '',
  orderBy: recent.orderBy ?? defaultOrderBy(model, view),
  pageSize: recent.limit ?? defaultRecentLimit,
  fields: [
    ...new Set([
      ...model.primaryKey,
      recordTitleField(model, view),
      ...titleFieldsOf(model, view),
      ...(recent.status === undefined ? [] : [recent.status]),
      ...(recent.row === undefined ? [] : navRowFields(recent.row as LayoutNode, model)),
      ...navMarkFields(recent.marks),
    ]),
  ],
})

/** What a group's row shows after its title for a record of its list read, by the record and its key. */
export type RowContentOf = (row: Record<string, unknown>, key: string) => ReactNode

// A record's status as shown, with its dot's tone and pulse; none in a group without a status field.
const recordStatus = (model: ResourceModel, view: ViewModel, recent: NavRecentModel, row: Record<string, unknown>) => {
  if (recent.status === undefined) return
  const value = String(row[recent.status] ?? '')
  return {
    label: model.fields[recent.status]?.type === 'enum' && value ? enumLabel(value, view.fields[recent.status]?.valueLabels) : value,
    tone: recent.tones?.[value] ?? 'neutral',
    pulse: recent.pulse?.includes(value) ?? false,
  }
}

// A record's mark from the fields the group's marks name; none without such marks, or when it marks nothing.
const fieldMark = (recent: NavRecentModel, row: Record<string, unknown>): RecordMark | undefined => {
  const marks = recent.marks
  if (typeof marks !== 'object') return
  const { strong, count, label, person } = marks
  const value = (name: string | undefined) => (name === undefined ? undefined : row[name])
  const mark: RecordMark = {
    ...(value(strong) === true && { strong: true }),
    ...(typeof value(count) === 'number' && { count: value(count) as number }),
    ...(typeof value(count) === 'string' && value(count) !== '' && { count: Number(value(count)) }),
    ...(typeof value(label) === 'string' && value(label) !== '' && { label: value(label) as string }),
    ...(value(person) != null && value(person) !== '' && { person: String(value(person)) }),
  }
  return Object.keys(mark).length > 0 ? mark : undefined
}

/**
 * List rows as sidebar records: titled like the record page by `titleOf`, dotted by their status when the group has one,
 * marked by the fields its marks name, with what `contentOf` gives each when the group has a row tree, active while open.
 */
export const recentRecords = (
  model: ResourceModel,
  view: ViewModel,
  recent: NavRecentModel,
  rows: Record<string, unknown>[],
  basePath: string,
  activeKey: string | undefined,
  titleOf: RecordTitleOf,
  contentOf?: RowContentOf,
): NavRecord[] => {
  return rows.map((row) => {
    const key = encodeKey(recordKey(model, row))
    const status = recordStatus(model, view, recent, row)
    const mark = fieldMark(recent, row)
    return {
      id: key,
      label: titleOf(model, view, row, key),
      href: appPath({ kind: 'record', resource: model.name, key }, basePath),
      ...(status && { status }),
      ...(contentOf && { content: contentOf(row, key) }),
      ...(mark && { fieldMark: mark }),
      active: key === activeKey,
    }
  })
}

/** Whether a record read anew differs from its row in a sidebar group on the fields the group shows: the group is then out of date. */
export const recentRowDiffers = (model: ResourceModel, fields: string[], rows: Record<string, unknown>[], key: string, record: Record<string, unknown>) => {
  const row = rows.find((entry) => encodeKey(recordKey(model, entry)) === key)
  return row !== undefined && fields.some((field) => !Object.is(row[field], record[field]))
}

/**
 * The hook that marks a group's records for the reader: by the fields its marks name, as each record holds them, or by
 * the project UI's `marks` hook the group names, called with its resource. None when the group names no marks, or a
 * hook no UI config registers, such as a plugin that is turned off.
 */
export const recentMarks = (resource: string, recent: NavRecentModel, hooks: Record<string, MarksHook> | undefined): ((records: readonly NavRecord[]) => Record<string, RecordMark> | undefined) | undefined => {
  const { marks } = recent
  if (typeof marks === 'object') return (records) => Object.fromEntries(records.flatMap((record) => (record.fieldMark ? [[record.id, record.fieldMark]] : [])))
  if (marks === undefined || !hooks || !Object.hasOwn(hooks, marks)) return
  const hook = hooks[marks]!
  return () => hook(resource)
}
