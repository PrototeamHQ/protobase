import { codeText, dateFieldText, dateRangeText, inlineFieldPaths, isEmptyFieldValue, numberFieldText, textFieldText, type DateFieldProps, type DateRangeFieldProps, type LayoutNode, type NumberFieldProps, type TextFieldProps, type ValueScope } from '@protobase/layout'
import type { DocumentData } from '@protobase/server'

// The text of a field component in a document's `Text`, its props already filled where it sits: the value
// as a page writes it, its `emptyText` when it has none.

// A document is drawn once and kept, so it writes no time relative to when it was drawn
const noRelative = () => {
  throw new Error('A document writes no relative time')
}

const fieldText = (node: LayoutNode, [value, to]: unknown[], data: DocumentData): string => {
  const input = { ...(data.locale !== undefined && { locale: data.locale }), now: Date.now(), relative: noRelative }
  switch (node.type) {
    case 'TextField': {
      const { format, locales } = node.props as TextFieldProps
      return format ? codeText(value, format, locales ?? data.locale) : textFieldText(value)
    }
    case 'NumberField':
      return numberFieldText(value, node.props as NumberFieldProps, data.locale)
    case 'DateField':
      return dateFieldText(value, node.props as DateFieldProps, input)
    case 'DateRangeField':
      return dateRangeText(value, to, node.props as DateRangeFieldProps, input)
    default:
      throw new Error(`<${node.type}> is no field component`)
  }
}

/** What a field component writes where `scope` is, a path through a relation read from the record it points at. */
export const inlineText = async (node: LayoutNode, scope: ValueScope, data: DocumentData): Promise<string> => {
  // A period is empty only when both its ends are
  const values = await Promise.all(inlineFieldPaths(node).map((path) => data.value(path, scope)))
  if (values.every((value) => isEmptyFieldValue(node.type, value))) return typeof node.props.emptyText === 'string' ? node.props.emptyText : ''
  return fieldText(node, values, data)
}
