import { defineBlock } from './create-node'
import type { Styled } from './blocks'
import type { LayoutChild, LayoutNode } from './node'

// React-admin's field components (https://marmelab.com/react-admin/Fields.html): one value of the record around them,
// read by `source` and drawn inline, so they sit in a `Text`, a `Link` or a `Summary` like a word of the sentence.

/** What every field component takes, as react-admin's `FieldProps`: the path of its value, and the text shown when it has none. */
export type InlineFieldProps = Styled & {
  /** A field of the records around it, looked up as `{{path}}` is: `title`, `plan.name`, `../title`. */
  source: string
  /** Shown when the value is empty; nothing is shown without it. */
  emptyText?: string
}

/** Intl options, as `Intl.NumberFormat` or `Intl.DateTimeFormat` take them: names to strings, numbers and booleans. */
export type IntlOptions = Record<string, string | number | boolean>

/** The props that hold a field component's Intl options, whose `{{path}}`s read the records around it, such as a currency `{{currency}}`. */
export const intlProps = ['options', 'sameYear'] as const

/**
 * How a `TextField` writes a code it holds: `country` a region code (ISO 3166) as its name, such as `IE` as "Ireland",
 * and `currencySign` a currency code (ISO 4217) as its sign, such as `GBP` as "£", each in `locales`.
 */
export type TextFormat = 'country' | 'currencySign'

/** The value as text, or with `format` the name or sign a code stands for. https://marmelab.com/react-admin/TextField.html */
export type TextFieldProps = InlineFieldProps & { format?: TextFormat; locales?: string | string[] }
/**
 * A number in the reader's locale, or `locales`, formatted by `Intl.NumberFormat` with `options`. With `format`, which
 * react-admin does not have, as a view's field format writes it instead: `duration` and `seconds` a number of
 * milliseconds, such as `2 min 5 s` or `125.0 s`, `bytes` and `decimal-bytes` a count of bytes, such as `1.5 GiB` or
 * `1.5 GB`. https://marmelab.com/react-admin/NumberField.html
 */
export type NumberFieldProps = InlineFieldProps & { locales?: string | string[]; options?: IntlOptions; format?: NumberFormat }

/** What a `NumberField`'s `format` writes its number as. */
export type NumberFormat = 'duration' | 'seconds' | 'bytes' | 'decimal-bytes'
/**
 * A date, a time or both in the reader's locale, or `locales`, formatted by `Intl.DateTimeFormat` with `options`.
 * `format="relative"`, which react-admin does not have, shows how long ago or ahead it is, such as "3 hours ago".
 * https://marmelab.com/react-admin/DateField.html
 */
export type DateFieldProps = InlineFieldProps & { showDate?: boolean; showTime?: boolean; locales?: string | string[]; options?: IntlOptions; format?: 'relative' | 'relative-short' }
/**
 * A period from the date `source` reads to the date `to` reads, each formatted as a `DateField` formats it with
 * `locales` and `options`, joined by `separator` (default " – "). A period of one day shows that day once; with
 * `sameYear`, the first day of a period that ends in the same year is formatted with those options instead, such as
 * `{ month: 'long', day: 'numeric' }` for "October 26 - October 30, 2026".
 */
export type DateRangeFieldProps = InlineFieldProps & { to: string; locales?: string | string[]; options?: IntlOptions; sameYear?: IntlOptions; separator?: string }
/** A mark for true and for false, with `valueLabelTrue` and `valueLabelFalse` as its words. https://marmelab.com/react-admin/BooleanField.html */
export type BooleanFieldProps = InlineFieldProps & { valueLabelTrue?: string; valueLabelFalse?: string }
/** A link to the address the value holds, showing `content` or the address. https://marmelab.com/react-admin/UrlField.html */
/** `sameTab` opens a web address in this tab, as the app's own pages open, instead of a new one. */
export type UrlFieldProps = InlineFieldProps & { content?: string; sameTab?: boolean }
/** The value as a chip. https://marmelab.com/react-admin/ChipField.html */
export type ChipFieldProps = InlineFieldProps

export const TextField = defineBlock<TextFieldProps>('TextField', false)
export const NumberField = defineBlock<NumberFieldProps>('NumberField', false)
export const DateField = defineBlock<DateFieldProps>('DateField', false)
export const DateRangeField = defineBlock<DateRangeFieldProps>('DateRangeField', false)
export const BooleanField = defineBlock<BooleanFieldProps>('BooleanField', false)
export const UrlField = defineBlock<UrlFieldProps>('UrlField', false)
export const ChipField = defineBlock<ChipFieldProps>('ChipField', false)

/** The field components' block types. */
export const inlineFieldTypes: ReadonlySet<string> = new Set(['TextField', 'NumberField', 'DateField', 'DateRangeField', 'BooleanField', 'UrlField', 'ChipField'])

/** The paths a field component reads: its `source`, and a `DateRangeField`'s `to`. */
export const inlineFieldPaths = (node: LayoutNode) => [String(node.props.source), ...(node.type === 'DateRangeField' && typeof node.props.to === 'string' ? [node.props.to] : [])]

export const isInlineField = (child: LayoutChild) => typeof child !== 'string' && !child.custom && inlineFieldTypes.has(child.type)

/** What runs on in a line of text: text, links, a `Text as="span"` and the field components. */
export const isInlineChild = (child: LayoutChild) => typeof child === 'string' || isInlineField(child) || (!child.custom && (child.type === 'Link' || child.type === 'Trans' || (child.type === 'Text' && ['span', 'strong', 'em'].includes(String(child.props.as)))))
