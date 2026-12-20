import { bytesText, byteUnitsOf } from '../bytes-format'
import { timeSpanText } from '../duration-format'
import { escapeMarkdown, valueText } from './markdown'
import type { TextFieldLabels } from './field-labels'

const isEmpty = (value: unknown) => value === null || value === undefined || value === ''

/**
 * A stored value as text, as its field's labels and format show it on the web: a size in bytes in its unit, a span of
 * time in its words, an `icon` format's label while it is true and nothing while it is not, anything else as
 * `valueText` writes it.
 */
export const fieldValueText = (value: unknown, labels: TextFieldLabels | undefined, locale?: string) => {
  if (labels?.format === 'icon') return value === true ? escapeMarkdown(labels.iconLabel ?? '') : ''
  if (isEmpty(value)) return valueText(value, labels?.valueLabels)
  const units = byteUnitsOf(labels?.format)
  if (units) return escapeMarkdown(bytesText(value, locale, units))
  const span = timeSpanText(labels?.format, value, locale)
  if (span !== undefined) return escapeMarkdown(span)
  return valueText(value, labels?.valueLabels)
}
