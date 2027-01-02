import { enumLabel, type FieldModel, type FieldViewModel } from '@protobase/schema'
import { bytesText, byteUnitsOf, exactBytesText, timeSpanText } from '@protobase/layout'
import { formatDate, formatDateTime, formatRelativeTime } from '../format/date'
import { formatAmount } from '../format/money'
import { viewerZone, zoneLabel } from '../format/zone'
import { fileShown } from './file-values'
import { formatTag } from '../locale/active-locale'
import { text as message } from './messages'

// A number with the view's prefix before it and suffix after it, such as `€1,200` or `120 m²`.
const affixed = (text: string, hints: FieldViewModel) => `${hints.prefix ?? ''}${text}${hints.suffix ?? ''}`

/**
 * A read-only rendering of a stored value, following the view's prefix, suffix, decimals, format and value label hints; a
 * timestamp on the clock of `zone`, the viewer's unless given. A boolean the view shows as an icon reads as the icon's
 * label while true, and as empty while false.
 */
export const displayValue = (field: FieldModel, value: unknown, hints: FieldViewModel = {}, zone = viewerZone(), now = Date.now()) => {
  if (value === null || value === undefined || value === '') return '—'
  // A span of time in milliseconds, after the view's prefix, such as `for 1.8 s`
  const span = field.type === 'integer' || field.type === 'bigint' || field.type === 'decimal' ? timeSpanText(hints.format, value, formatTag()) : undefined
  if (span !== undefined) return affixed(span, hints)
  switch (field.type) {
    case 'boolean':
      if (hints.format === 'icon') return value === true ? (hints.iconLabel ?? message('yes')) : '—'
      return value ? message('yes') : message('no')
    case 'file':
      return fileShown(value)?.name ?? '—'
    case 'enum':
      return enumLabel(String(value), hints.valueLabels)
    case 'timestamp': {
      const ms = Date.parse(String(value))
      return hints.format === 'relative' ? formatRelativeTime(Math.round((now - ms) / 1000)) : formatDateTime(ms, zone)
    }
    case 'date':
      return formatDate(Date.parse(String(value)))
    case 'decimal': {
      if (hints.format === 'percent') return `${Number(value)}%`
      if (hints.currency !== undefined) return formatAmount(Number(value), hints.currency, hints.decimals, hints.suffix)
      const text = hints.decimals === undefined ? String(value) : Number(value).toFixed(hints.decimals)
      return affixed(Number(text).toLocaleString(formatTag(), { minimumFractionDigits: hints.decimals ?? 0, maximumFractionDigits: hints.decimals ?? 20 }), hints)
    }
    case 'integer':
    case 'bigint': {
      const units = byteUnitsOf(hints.format)
      if (units) return bytesText(value, formatTag(), units)
      return affixed(String(value), hints)
    }
    default:
      return typeof value === 'object' ? JSON.stringify(value) : String(value)
  }
}

/**
 * The hover label of a shown value: the time zone a timestamp is shown in, or its exact time when shown relative; the
 * exact count of a size in bytes; nothing for other values.
 */
export const valueTitle = (field: FieldModel, value: unknown, zone = viewerZone(), hints: FieldViewModel = {}) => {
  if (byteUnitsOf(hints.format) && (field.type === 'integer' || field.type === 'bigint')) return exactBytesText(value, formatTag())
  if (field.type !== 'timestamp' || typeof value !== 'string') return undefined
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) return undefined
  if (hints.format === 'relative') return formatDateTime(ms, zone)
  return message('shownIn', { zone: zoneLabel(ms, zone) })
}
