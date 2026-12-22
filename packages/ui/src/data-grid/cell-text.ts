import { enumLabel } from '@protobase/schema'
import { bytesText } from '@protobase/layout'
import { formatTag } from '../locale/active-locale'
import { formatDate, formatDateTime, formatRelativeTime } from '../format/date'
import { formatInt, formatPercent, formatSigned } from '../format/number'
import { formatMoney } from '../format/money'
import { fileShown } from '../live/file-values'
import type { ColumnSpec } from './column-spec'
import { text } from './messages'

/** A relation cell's text: the related record's name when the row carries it, else its key. */
export const relationLabel = (value: unknown) => (typeof value === 'object' && value !== null && 'name' in value ? String(value.name) : String(value))

/** The text a cell of `spec` shows for `value`; `undefined` when it shows only an icon, such as a ticked boolean. */
export const cellText = (spec: ColumnSpec, value: unknown): string | undefined => {
  if (value === null || value === undefined) return '—'
  switch (spec.kind) {
    case 'text':
    case 'id':
      return String(value)
    case 'money':
      // A money column is made with its currency, so an amount never shows in a currency that was guessed
      if (spec.currency === undefined) throw new Error(`Money column "${spec.id}" has no currency`)
      return `${formatMoney(Number(value), spec.currency, spec.decimals)}${spec.suffix ?? ''}`
    case 'date':
      return formatDate(Number(value))
    case 'datetime':
      return spec.relative ? formatRelativeTime(Math.round((Date.now() - Number(value)) / 1000)) : formatDateTime(Number(value))
    case 'number':
      return `${spec.prefix ?? ''}${formatInt(Number(value))}${spec.suffix ?? ''}`
    case 'signed':
      return `${spec.prefix ?? ''}${formatSigned(Number(value))}${spec.suffix ?? ''}`
    case 'percent':
      return Number(value) === 0 ? '—' : formatPercent(Number(value))
    case 'bytes':
      return bytesText(value, formatTag(), spec.byteUnits)
    case 'status':
      return enumLabel(String(value), spec.labels)
    case 'relation':
      return relationLabel(value)
    case 'boolean':
      // A column with a mark shows only true values, by their icon
      if (spec.mark) return value ? undefined : ''
      return value ? undefined : text('no')
    case 'file':
      return fileShown(value)?.name ?? '—'
    case 'user':
      return spec.users?.(String(value))?.name ?? String(value)
  }
}
