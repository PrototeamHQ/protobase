import type { ReactNode } from 'react'
import { booleanFieldText, codeText, dateFieldText, dateRangeText, isEmptyFieldValue, numberFieldText, safeFieldUrl, textFieldText, type BooleanFieldProps, type DateFieldProps, type DateRangeFieldProps, type InlineFieldProps, type NumberFieldProps, type TextFieldProps, type UrlFieldProps } from '@protobase/layout'
import { enumLabel, type FieldModel, type FieldViewModel } from '@protobase/schema'
import { formatRelativeTime } from '../../../format/date'
import { formatTag } from '../../../locale/active-locale'
import { text as message } from '../../../live/messages'
import { Skeleton } from '../../../primitives/skeleton'
import { TrueMark } from '../../../primitives/true-mark'
import { useAdminMeta } from '../../meta-gate'
import { ValueBadge } from '../../value-badge'
import { useScopedPathValue } from '../use-path-value'
import { propsOf, type BlockProps } from './block-props'

// React-admin's field components: one value of the records around them, inline, formatted as react-admin formats it.

// `field` is missing for an item of a JSON list, which no model describes
type Shown = { value: unknown; field: FieldModel | undefined; hints: FieldViewModel | undefined; props: InlineFieldProps }

/** A field component: its value drawn by `show`, `emptyText` when empty, and nothing while there is no value to read. */
const inlineField = (show: (shown: Shown) => ReactNode) =>
  function InlineFieldBlock({ node, className }: BlockProps) {
    const props = propsOf<InlineFieldProps>(node)
    const { views } = useAdminMeta()
    const read = useScopedPathValue(props.source)
    if (read.state === 'missing') return null
    if (read.state === 'loading') return <Skeleton className="inline-block h-3 w-16 align-middle" />
    if (isEmptyFieldValue(node.type, read.value)) return props.emptyText ? <span className={className}>{props.emptyText}</span> : null
    if (read.state === 'plain') return <span className={className}>{show({ value: read.value, field: undefined, hints: undefined, props })}</span>
    return <span className={className}>{show({ value: read.value, field: read.field, hints: views[read.model.name]?.fields[read.field.name], props })}</span>
  }

// An enum's value as its label, as everywhere else it is shown
const labelled = ({ value, field, hints }: Shown) => (field?.type === 'enum' && typeof value === 'string' ? enumLabel(value, hints?.valueLabels) : textFieldText(value))

// A code as the name or sign it stands for, with `format`
export const TextFieldBlock = inlineField((shown) => {
  const { format, locales } = shown.props as TextFieldProps
  return format ? codeText(shown.value, format, locales ?? formatTag()) : labelled(shown)
})

export const NumberFieldBlock = inlineField(({ value, props }) => <span className="tabular-nums">{numberFieldText(value, props as NumberFieldProps, formatTag())}</span>)

export const DateFieldBlock = inlineField(({ value, props }) => {
  const shown = dateFieldText(value, props as DateFieldProps, { locale: formatTag(), now: Date.now(), relative: formatRelativeTime })
  return <time dateTime={String(value)}>{shown}</time>
})

// The period's end is read where its start is; a period with one end shows that one, and is empty without either
export const DateRangeFieldBlock = ({ node, className }: BlockProps) => {
  const props = propsOf<DateRangeFieldProps>(node)
  const from = useScopedPathValue(props.source)
  const to = useScopedPathValue(props.to)
  if (from.state === 'missing') return null
  if (from.state === 'loading' || to.state === 'loading') return <Skeleton className="inline-block h-3 w-16 align-middle" />
  const end = to.state === 'missing' ? undefined : to.value
  if (isEmptyFieldValue(node.type, from.value) && isEmptyFieldValue(node.type, end)) return props.emptyText ? <span className={className}>{props.emptyText}</span> : null
  return <span className={className}>{dateRangeText(from.value, end, props, { locale: formatTag(), now: Date.now(), relative: formatRelativeTime })}</span>
}

export const BooleanFieldBlock = inlineField(({ value, props }) => {
  const words = booleanFieldText(value as boolean, props as BooleanFieldProps, { yes: message('yes'), no: message('no') })
  return value ? <TrueMark label={words} className="align-middle" /> : <span className="text-faint-foreground">{words}</span>
})

// An address that could run code shows as text, not as a link
export const UrlFieldBlock = inlineField(({ value, props }) => {
  const url = String(value)
  const shown = (props as UrlFieldProps).content ?? url
  const safe = safeFieldUrl(url)
  if (safe === undefined) return shown
  return (
    <a href={safe} className="font-medium text-primary-text hover:underline" {...(/^https?:/i.test(safe) && (props as UrlFieldProps).sameTab !== true && { target: '_blank', rel: 'noreferrer' })}>
      {shown}
    </a>
  )
})

export const ChipFieldBlock = inlineField((shown) => (
  <ValueBadge value={shown.value} hints={shown.hints}>
    {labelled(shown)}
  </ValueBadge>
))
