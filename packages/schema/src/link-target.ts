import { fillText, hrefField, valueText } from './address-template'
import { recordValueAt } from './template-path'

/** `href` with every `{{path}}` replaced by the record's value, percent-encoded; a missing value becomes empty. */
export const fillHref = (href: string, record: Record<string, unknown> = {}) => fillText(href, (path) => encodeURIComponent(valueText(recordValueAt(record, path))))

const webUrl = (value: unknown) => {
  if (typeof value !== 'string' || !URL.canParse(value)) return undefined
  const url = new URL(value)
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined
}

/**
 * Where a link action's `href` goes from `record`: an href that is only `{field}` is the record's value as it is, when
 * that is an `https:` or `http:` URL, and nothing otherwise; any other href is filled by `fillHref`.
 */
export const linkTarget = (href: string, record: Record<string, unknown> = {}) => {
  const field = hrefField(href)
  return field === undefined ? fillHref(href, record) : webUrl(recordValueAt(record, field))
}
