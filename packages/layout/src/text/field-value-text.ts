import { bytesText } from '../bytes-format'
import { durationText } from '../duration-format'
import { escapeMarkdown, valueText } from './markdown'
import type { TextFieldLabels } from './field-labels'

const isEmpty = (value: unknown) => value === null || value === undefined || value === ''

/**
 * A stored value as text, as its field's labels and format show it on the web: a size in bytes in its binary unit, an
 * `icon` format's label while it is true and nothing while it is not, anything else as `valueText` writes it.
 */
export const fieldValueText = (value: unknown, labels: TextFieldLabels | undefined, locale?: string) => {
  if (labels?.format === 'icon') return value === true ? escapeMarkdown(labels.iconLabel ?? '') : ''
  if (labels?.format === 'bytes' && !isEmpty(value)) return escapeMarkdown(bytesText(value, locale))
  if (labels?.format === 'duration' && !isEmpty(value)) return escapeMarkdown(durationText(value, locale))
  return valueText(value, labels?.valueLabels)
}
