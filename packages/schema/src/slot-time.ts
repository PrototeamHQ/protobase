// `{{@now.<format>}}` and `{{@local.<format>.<field>}}`: a moment as a slot the browser fills puts it, in the reader's
// time zone, in one of a few fixed formats. https://tc39.es/ecma402/#datetimeformat-objects

/**
 * How `@now` writes the moment it is filled: `2026-12-20`, `14:30`, `2026-12-20 14:30`, `2026-12-20T14:30:00+01:00`
 * or, in words, `20 Dec, 14:30`.
 */
export const nowFormats = ['date', 'time', 'datetime', 'iso', 'short'] as const
/** How `@local` writes a date or timestamp field: as `@now` does, but `iso`, which the field's own value already is. */
export const localFormats = ['date', 'time', 'datetime', 'short'] as const

export type MomentFormat = (typeof nowFormats)[number]

const parts = (at: Date, timeZone: string) => {
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset' })
  return Object.fromEntries(formatter.formatToParts(at).map((part) => [part.type, part.value])) as Record<Intl.DateTimeFormatPartTypes, string>
}

// `GMT+01:00` as an ISO offset, `+01:00`; UTC, named `GMT` or `GMT+00:00` as the engine has it, is `Z`
const offsetOf = (name: string) => (name === 'GMT' || name === 'GMT+00:00' ? 'Z' : name.slice(3))

// The month in three letters, the same in any language the browser runs in
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `at` in `format`, as the clock reads in `timeZone`, an IANA name such as `Europe/Amsterdam`. */
export const formatMoment = (at: Date, format: MomentFormat, timeZone: string): string => {
  const { year, month, day, hour, minute, second, timeZoneName } = parts(at, timeZone)
  const date = `${year}-${month}-${day}`
  const time = `${hour}:${minute}`
  if (format === 'date') return date
  if (format === 'time') return time
  if (format === 'datetime') return `${date} ${time}`
  if (format === 'short') return `${Number(day)} ${months[Number(month) - 1]}, ${time}`
  return `${date}T${time}:${second}${offsetOf(timeZoneName)}`
}

/**
 * A field's value in `format` in `timeZone`: a timestamp as the clock read there; a date, which has no time of day nor
 * zone, as it is for `date`; nothing for anything that is no moment.
 */
export const formatFieldMoment = (value: unknown, type: 'date' | 'timestamp', format: (typeof localFormats)[number], timeZone: string): string | undefined => {
  if (typeof value !== 'string' || value === '') return
  if (type === 'date') return format === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined
  const at = new Date(value)
  return Number.isNaN(at.getTime()) ? undefined : formatMoment(at, format, timeZone)
}

/** The time zone the reader's browser runs in, which `@now` and `@local` fill their slots in. */
export const readerTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
