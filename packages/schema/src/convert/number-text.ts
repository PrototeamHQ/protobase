/** The mark between a number's whole part and its fraction. */
export type DecimalSeparator = '.' | ','

// The largest power of ten a JavaScript number has, past which a text would only make pages of zeros.
const largestExponent = 308

/**
 * A number in scientific notation (`-1.5e3`) as a plain decimal (`-1500`), digit by digit, so none is rounded. Undefined
 * when the text is no such number, or one too large or small to write out.
 */
export const plainDecimal = (text: string) => {
  const match = /^([-+]?)(\d+)(?:\.(\d+))?e([-+]?\d+)$/i.exec(text)
  if (!match) return undefined
  const [, sign, whole, fraction = '', power] = match
  const exponent = Number(power)
  if (Math.abs(exponent) > largestExponent) return undefined
  const digits = `${'0'.repeat(Math.max(0, -exponent))}${whole}${fraction}${'0'.repeat(Math.max(0, exponent - fraction.length))}`
  const point = Math.max(0, -exponent) + whole!.length + exponent
  const before = digits.slice(0, point).replace(/^0+(?=\d)/, '')
  const after = digits.slice(point).replace(/0+$/, '')
  return `${sign === '-' ? '-' : ''}${before}${after && `.${after}`}`
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A number written as text, as a plain decimal (`-1234.5`): digits grouped by thousands with the other separator or
 * spaces, and the `decimal` separator before the fraction. Undefined when the text is no such number.
 */
export const parseNumberText = (text: string, decimal: DecimalSeparator) => {
  const group = `[${escapeRegExp(decimal === '.' ? ',' : '.')}\\s\\u00a0\\u202f']`
  const pattern = new RegExp(`^([-+]?)(\\d{1,3}(?:${group}\\d{3})+|\\d+)(?:${escapeRegExp(decimal)}(\\d+))?$`)
  const match = pattern.exec(text.trim())
  if (match) return `${match[1] === '-' ? '-' : ''}${match[2]!.replace(/\D/g, '')}${match[3] ? `.${match[3]}` : ''}`
  // Scientific notation, as programs write very large or small numbers
  return decimal === '.' ? plainDecimal(text.trim()) : undefined
}
