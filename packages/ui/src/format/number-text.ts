import { type DecimalSeparator } from '@protobase/schema/internal'
import { formatTag } from '../locale/active-locale'

export { parseNumberText, type DecimalSeparator } from '@protobase/schema/internal'

/** The decimal separator `locale` writes, the screens' unless given: `,` for nl-NL and de-DE, `.` for en-GB. */
export const localeDecimal = (locale = formatTag()): DecimalSeparator =>
  new Intl.NumberFormat(locale).formatToParts(1.5).find((part) => part.type === 'decimal')?.value === ',' ? ',' : '.'
