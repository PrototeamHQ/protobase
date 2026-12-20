// How long ago a moment was in words, as the web's relative time reads: the largest unit it spans, "now" under 45 seconds.

const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
]

/**
 * "5 minutes ago", "yesterday", "in 3 hours", or with `style` `short` the short words of `shortRelativeText`; `seconds`
 * is how long ago it was, negative for a time to come.
 */
export const relativeTimeText = (seconds: number, locale?: string, style?: 'short') => {
  if (style === 'short') return shortRelativeText(seconds)
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const away = Math.abs(seconds)
  const [unit, size] = units.find(([, size]) => away >= size) ?? ['second', 1]
  if (unit === 'second' && away < 45) return format.format(0, 'second')
  return format.format(-Math.sign(seconds) * Math.floor(away / size), unit)
}

/**
 * How long ago or ahead in a narrow line, in the text form's English, as the app's own words read: "just now",
 * "12 min ago", "3 h ago", "yesterday", "2 days ago", "in 12 min", "in 3 h", "tomorrow", "in 2 days".
 */
export const shortRelativeText = (seconds: number) => {
  const away = Math.abs(seconds)
  const ahead = seconds < 0
  if (away < 60) return 'just now'
  if (away < 3600) return ahead ? `in ${Math.floor(away / 60)} min` : `${Math.floor(away / 60)} min ago`
  if (away < 86_400) return ahead ? `in ${Math.floor(away / 3600)} h` : `${Math.floor(away / 3600)} h ago`
  const days = Math.floor(away / 86_400)
  if (days === 1) return ahead ? 'tomorrow' : 'yesterday'
  return ahead ? `in ${days} day${days === 1 ? '' : 's'}` : `${days} day${days === 1 ? '' : 's'} ago`
}
