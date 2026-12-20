// A span of time held in milliseconds, written as a person reads it: in its largest unit, with one decimal below 10 of
// it, and minutes or hours with the next unit after them.

const units = [
  { unit: 'h', ms: 3_600_000 },
  { unit: 'min', ms: 60_000 },
  { unit: 's', ms: 1_000 },
] as const

const number = (value: number, locale: string | undefined, decimals: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: decimals }).format(value)

/**
 * A number of milliseconds as the `duration` format shows it, such as `850 ms`, `1.8 s`, `42 s`, `2 min 5 s` or
 * `1 h 4 min`, in `locale`, the runtime's own when omitted. A value that is no number is written as it is.
 */
export const durationText = (value: unknown, locale?: string): string => {
  const ms = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN
  if (!Number.isFinite(ms)) return String(value)
  const sign = ms < 0 ? '-' : ''
  const whole = Math.abs(ms)
  if (whole < 1_000) return `${sign}${number(whole, locale, 0)} ms`
  if (whole < 60_000) return `${sign}${number(whole / 1_000, locale, whole < 10_000 ? 1 : 0)} s`
  const [big, small] = whole < 3_600_000 ? [units[1], units[2]] : [units[0], units[1]]
  const first = Math.floor(whole / big.ms)
  const rest = Math.round((whole - first * big.ms) / small.ms)
  // A rest that rounds up to a whole of the bigger unit carries over
  const [shownFirst, shownRest] = rest * small.ms >= big.ms ? [first + 1, 0] : [first, rest]
  return `${sign}${number(shownFirst, locale, 0)} ${big.unit}${shownRest > 0 ? ` ${number(shownRest, locale, 0)} ${small.unit}` : ''}`
}
