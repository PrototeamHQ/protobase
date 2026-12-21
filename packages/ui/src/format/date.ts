import { cachedFormat } from './intl-cache'
import { text } from './messages'
import { viewerZone } from './zone'

// Dates, months and weekdays are zone-free days, kept in UTC; times are the viewer's, in `zone`.
const dateFormat = (name: string, options: Intl.DateTimeFormatOptions) => () => cachedFormat(`date:${name}`, (tag) => new Intl.DateTimeFormat(tag, { ...options, timeZone: 'UTC' }))
const day = dateFormat('day', { day: 'numeric', month: 'short', year: 'numeric' })
const dayShort = dateFormat('dayShort', { day: 'numeric', month: 'short' })
const month = dateFormat('month', { month: 'long', year: 'numeric' })
const monthName = dateFormat('monthName', { month: 'long' })
const weekday = dateFormat('weekday', { weekday: 'short' })
const weekdayDate = dateFormat('weekdayDate', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })

export const formatDate = (ms: number) => day().format(ms)

export const formatDayShort = (ms: number) => dayShort().format(ms)

const zonedFormats = (zone: string) =>
  cachedFormat(`zoned:${zone}`, (tag) => ({
    day: new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', year: 'numeric', timeZone: zone }),
    time: new Intl.DateTimeFormat(tag, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone }),
  }))

/** "6 Oct 2026, 16:32": an instant on the clock of `zone`, the viewer's unless given. */
export const formatDateTime = (ms: number, zone = viewerZone()) => {
  const formats = zonedFormats(zone)
  return `${formats.day.format(ms)}, ${formats.time.format(ms)}`
}

/** "October 2026". */
export const formatMonth = (ms: number) => month().format(ms)

/** "October". */
export const formatMonthName = (ms: number) => monthName().format(ms)

/** "October – December 2026": the months from `from` to `to`, both included. */
export const formatMonthRange = (from: number, to: number) => month().formatRange(from, to)

/** "Mon". */
export const formatWeekday = (ms: number) => weekday().format(ms)

/** "Monday, 12 Oct 2026". */
export const formatWeekdayDate = (ms: number) => weekdayDate().format(ms)

/** "12–18 Oct 2026", "28 Dec 2026 – 3 Jan 2027": the days from `from` to `to`, both included. */
export const formatDayRange = (from: number, to: number) => day().formatRange(from, to)

/** "09:30": an instant's time on the clock of `zone`, the viewer's unless given. */
export const formatTime = (ms: number, zone = viewerZone()) => zonedFormats(zone).time.format(ms)

export const formatAgo = (seconds: number) => {
  if (seconds < 60) return text('secondsAgo', { count: seconds })
  if (seconds < 3600) return text('minutesAgo', { count: Math.floor(seconds / 60) })
  if (seconds < 86_400) return text('hoursAgo', { count: Math.floor(seconds / 3600) })
  return text('daysAgo', { count: Math.floor(seconds / 86_400) })
}

const relative = (style?: 'short') => (style ? cachedFormat('relative-short', (tag) => new Intl.RelativeTimeFormat(tag, { numeric: 'auto', style })) : cachedFormat('relative', (tag) => new Intl.RelativeTimeFormat(tag, { numeric: 'auto' })))

const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
]

/**
 * "5 minutes ago", "yesterday", "in 3 hours", or with `style` `short` the narrow words of `formatShortRelative`, "12 min
 * ago"; `seconds` is how long ago it was, negative for a time to come.
 */
export const formatRelativeTime = (seconds: number, style?: 'short') => {
  if (style === 'short') return formatShortRelative(seconds)
  const away = Math.abs(seconds)
  const [unit, size] = units.find(([, size]) => away >= size) ?? ['second', 1]
  if (unit === 'second' && away < 45) return text('justNow')
  return relative(style).format(-Math.sign(seconds) * Math.floor(away / size), unit)
}

/**
 * How long ago or ahead, as people say it in a narrow line, the same words wherever it runs: "just now", "12 min ago",
 * "3 h ago", "yesterday", "2 days ago", and "in 12 min", "in 3 h", "tomorrow", "in 2 days" for a time to come.
 */
export const formatShortRelative = (seconds: number) => {
  const away = Math.abs(seconds)
  const ahead = seconds < 0
  if (away < 60) return text('justNow')
  if (away < 3600) return text(ahead ? 'inMinutes' : 'minutesAgo', { count: Math.floor(away / 60) })
  if (away < 86_400) return text(ahead ? 'inHours' : 'hoursAgo', { count: Math.floor(away / 3600) })
  const days = Math.floor(away / 86_400)
  if (days === 1) return text(ahead ? 'agoTomorrow' : 'agoYesterday')
  return text(ahead ? 'inDays' : 'agoDays', { count: days })
}
