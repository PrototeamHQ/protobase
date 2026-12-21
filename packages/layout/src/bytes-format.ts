// A count of bytes as the `bytes` and `decimal-bytes` formats write it, shared by the web and the text form so both read
// the same.

/** Binary units of 1024, such as `GiB`, or decimal units of 1000, such as `GB`. */
export type ByteUnits = 'binary' | 'decimal'

const scales = {
  binary: { base: 1024, units: ['KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB'] },
  decimal: { base: 1000, units: ['KB', 'MB', 'GB', 'TB', 'PB', 'EB'] },
} as const

/** The units a field format writes a count of bytes in, `bytes` binary and `decimal-bytes` decimal; none for another format. */
export const byteUnitsOf = (format: string | undefined): ByteUnits | undefined => (format === 'bytes' ? 'binary' : format === 'decimal-bytes' ? 'decimal' : undefined)

// A whole count of bytes: a bigint comes from the API as a string of digits, which a number could round
const byteCount = (value: unknown) => {
  if (typeof value === 'bigint') return value
  if (typeof value === 'number' && Number.isInteger(value)) return BigInt(value)
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value)
  return
}

const roundedTo = (amount: number, decimals: number) => Math.round(amount * 10 ** decimals) / 10 ** decimals

const inBytes = (count: bigint, locale: string | undefined) => new Intl.NumberFormat(locale, { style: 'unit', unit: 'byte', unitDisplay: 'long' }).format(count)

/**
 * A count of bytes in the largest unit of `units` it fills, binary such as `1.5 GiB` by default or decimal such as
 * `1.5 GB`: one decimal below 10 of the unit, `1.0 GiB` too, none from 10 on, and the count in words below one unit,
 * such as `512 bytes`, in `locale`, the runtime's own when omitted. A value that is no whole number is written as it is.
 */
export const bytesText = (value: unknown, locale?: string, units: ByteUnits = 'binary') => {
  const count = byteCount(value)
  if (count === undefined) return String(value)
  const { base, units: names } = scales[units]
  const sign = count < 0n ? -1 : 1
  let amount = Math.abs(Number(count))
  let unit = -1
  while (amount >= base && unit < names.length - 1) {
    amount /= base
    unit++
  }
  if (unit < 0) return inBytes(count, locale)
  // One decimal below 10, kept when it is 0, so `1.0 GiB` reads as precise as `1.5 GiB`; an amount that rounds up to
  // 10 drops it, and one that rounds up to a whole next unit is written in it, `1.0 MiB` rather than `1,024 KiB`
  let decimals = amount < 10 ? 1 : 0
  if (roundedTo(amount, decimals) >= 10) decimals = 0
  if (roundedTo(amount, decimals) >= base && unit < names.length - 1) {
    amount /= base
    unit++
    decimals = 1
  }
  return `${new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(sign * amount)} ${names[unit]}`
}

/** The exact count of bytes in words, such as `1,610,612,736 bytes`, which the byte formats show on hover; `undefined` for a value that is no whole number. */
export const exactBytesText = (value: unknown, locale?: string) => {
  const count = byteCount(value)
  return count === undefined ? undefined : inBytes(count, locale)
}
