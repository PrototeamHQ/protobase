import * as primitives from '@react-pdf/primitives'
import { fillProps, isLayoutNode, pointerOf, scopeValue, type LayoutChild, type LayoutNode, type LayoutValue, type ValueScope } from '@protobase/layout'
import { fillText, valueText } from '@protobase/schema/internal'
import type { DocumentData } from '@protobase/server'
import { Children, createElement, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react'
import type { Style } from '../blocks'
import { inlineText } from './inline-text'
import { styleOf, textStyleOf, transformed, type Sheets, type TextStyle } from './styles'

// A document's tree drawn as React PDF's elements for one record: each drawing block one element and nothing around it,
// so its flex layout is the one its styles give; the layout blocks that read and show records draw fragments, which
// React PDF leaves out; and a `Text`'s runs of text joined into one string, as a written text is.

/** A text the document prints, its `textTransform` done, and the styles that choose its font. */
export type Printed = { text: string; style: TextStyle }

/** What drawing one element knows: the data, the style sheets around it, the text styles it inherits, and the list around it. */
type Drawing = { data: DocumentData; sheets: Sheets; textStyle: TextStyle; printed: Printed[]; list?: Record<string, unknown>[] }

const isObject = (value: LayoutValue | undefined): value is Record<string, LayoutValue> => typeof value === 'object' && value !== null && !Array.isArray(value) && !isLayoutNode(value)

// The props React PDF takes as they are written, when the element has them
const given = (node: LayoutNode, names: string[]) => Object.fromEntries(names.flatMap((name) => (node.props[name] === undefined ? [] : [[name, node.props[name]]])))

const row: Style = { flexDirection: 'row' }
const column: Style = { flexDirection: 'column' }

const pushed = (scope: ValueScope, record: Record<string, unknown>, row?: { index: number; count: number }): ValueScope => ({ ...scope, stack: [...scope.stack, { record, ...(row && { row }) }] })

// Runs of text side by side as one string, so a line is laid out as the one string it reads as
const joined = (parts: ReactNode[]) =>
  parts.reduce<ReactNode[]>((all, part) => {
    const last = all.at(-1)
    if (typeof part === 'string' && typeof last === 'string') all[all.length - 1] = last + part
    else if (part !== null && part !== '') all.push(part)
    return all
  }, [])

// The runs of text among `parts`, those in the fragments of layout blocks too; a `Text` among them lists its own
const runsOf = (parts: ReactNode[]): string[] =>
  parts.flatMap((part) => {
    if (typeof part === 'string') return [part]
    return isValidElement<{ children?: ReactNode }>(part) && part.type === Fragment ? runsOf(Children.toArray(part.props.children)) : []
  })

// Notes what the text parts of an element print in `style`
const print = (drawing: Drawing, parts: ReactNode[], style: TextStyle) => {
  for (const text of runsOf(parts)) drawing.printed.push({ text: transformed(text, style), style })
}

const drawChildren = (children: readonly LayoutChild[], pointer: string, scope: ValueScope, drawing: Drawing, inText: boolean): Promise<ReactNode[]> =>
  Promise.all(
    children.map((child, index) => {
      if (typeof child !== 'string') return draw(child, pointerOf(pointer, 'children', index), scope, drawing, inText)
      // Between blocks, text is only the JSX's spacing, which a page does not draw
      return inText ? fillText(child, (path) => valueText(scopeValue(scope, path))) : null
    }),
  )


// A `Show`'s or `Switch`'s fallback, drawn where it stands
const drawFallback = async (node: LayoutNode, pointer: string, scope: ValueScope, drawing: Drawing, inText: boolean): Promise<ReactNode> => {
  const fallback = node.props.fallback
  if (fallback === undefined) return null
  if (typeof fallback === 'string') return inText ? fallback : null
  const elements = (Array.isArray(fallback) ? fallback : [fallback]).filter(isLayoutNode)
  const drawn = await Promise.all(elements.map((element, index) => draw(element, pointerOf(pointer, 'props', 'fallback', ...(Array.isArray(fallback) ? [index] : [])), scope, drawing, inText)))
  return fragment(drawn)
}

const fragment = (parts: ReactNode[]): ReactNode => createElement(Fragment, null, ...parts)

/** One element of the tree, at `pointer`, as React PDF draws it where `scope` is. */
const draw = async (written: LayoutNode, pointer: string, scope: ValueScope, drawing: Drawing, inText: boolean): Promise<ReactNode> => {
  const node = fillProps(written, scope)
  const { data } = drawing
  const style = (lead: Style[] = []) => styleOf(node.props.style, drawing.sheets, lead)
  const children = (inner: Drawing = drawing, text = inText, at = scope) => drawChildren(node.children, pointer, at, inner, text)
  switch (node.type) {
    case 'Page': {
      const sheets = isObject(node.props.styles) ? [node.props.styles, ...drawing.sheets] : drawing.sheets
      const inner = { ...drawing, sheets }
      const own = styleOf(node.props.style, sheets)
      const page = { ...inner, textStyle: textStyleOf(own, drawing.textStyle) }
      return createElement(primitives.Page, { ...given(node, ['size', 'orientation', 'wrap']), ...(own && { style: own }) }, ...(await children(page)))
    }
    case 'Box':
    case 'Row':
    case 'Column': {
      const own = style(node.type === 'Row' ? [row] : node.type === 'Column' ? [column] : [])
      const inner = { ...drawing, textStyle: textStyleOf(own, drawing.textStyle) }
      return createElement(primitives.View, { ...given(node, ['wrap', 'fixed']), ...(own && { style: own }) }, ...(await children(inner)))
    }
    case 'Text': {
      const own = style()
      const inner = { ...drawing, textStyle: textStyleOf(own, drawing.textStyle) }
      const parts = joined(await children(inner, true))
      // A line of empty values draws nothing, as an address line the record leaves empty
      if (parts.length === 0) return null
      print(drawing, parts, inner.textStyle)
      return createElement(primitives.Text, { ...given(node, ['wrap', 'fixed']), ...(own && { style: own }) }, ...parts)
    }
    case 'Watermark': {
      const own = style()
      const textStyle = styleOf(node.props.textStyle, drawing.sheets)
      const inner = { ...drawing, textStyle: textStyleOf(textStyle, textStyleOf(own, drawing.textStyle)) }
      const parts = joined(await children(inner, true))
      print(drawing, parts, inner.textStyle)
      return createElement(primitives.View, { fixed: true, ...(own && { style: own }) }, createElement(primitives.Text, textStyle ? { style: textStyle } : null, ...parts))
    }
    case 'PageNumber': {
      const own = style()
      const format = String(node.props.format)
      print(drawing, [format.replaceAll('{page}', '0123456789').replaceAll('{pages}', '0')], textStyleOf(own, drawing.textStyle))
      const render = ({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) => format.replaceAll('{page}', String(pageNumber)).replaceAll('{pages}', String(totalPages))
      return createElement(primitives.Text, { ...given(node, ['fixed']), ...(own && { style: own }), render })
    }
    case 'Show':
      return (await data.holds(String(node.props.when), scope)) ? fragment(await children()) : drawFallback(node, pointer, scope, drawing, inText)
    case 'Switch': {
      for (const [index, match] of node.children.entries()) {
        if (typeof match === 'string') continue
        const filled = fillProps(match, scope)
        if (await data.holds(String(filled.props.when), scope)) return fragment(await drawChildren(match.children, pointerOf(pointer, 'children', index), scope, drawing, inText))
      }
      return drawFallback(node, pointer, scope, drawing, inText)
    }
    case 'ReferenceField':
    case 'RecordCard': {
      const [record] = data.rows(pointer, scope)
      return record ? fragment(await children(drawing, inText, pushed(scope, record))) : null
    }
    case 'ReferenceManyField':
      return fragment(await children({ ...drawing, list: data.rows(pointer, scope) }))
    case 'RecordsIterator': {
      const list = drawing.list ?? []
      const each = await Promise.all(list.map((record, index) => drawChildren(node.children, pointer, pushed(scope, record, { index, count: list.length }), { ...drawing, list: undefined }, inText)))
      return fragment(each.map((parts) => fragment(parts)))
    }
    default:
      // The field components, which the check keeps inside a `Text`
      return inlineText(node, scope, data)
  }
}

/** The document drawn: React PDF's `Document` element, and every text it prints with the styles that choose its font. */
export const drawDocument = async (tree: LayoutNode, data: DocumentData): Promise<{ element: ReactElement; printed: Printed[] }> => {
  const node = fillProps(tree, data.scope)
  const sheets = isObject(node.props.styles) ? [node.props.styles] : []
  const drawing: Drawing = { data, sheets, textStyle: {}, printed: [] }
  const pages = await drawChildren(node.children, '', data.scope, drawing, false)
  // Its title is filled as a text prop is, from the record
  const meta = given(node, ['title', 'author', 'subject', 'language'])
  return { element: createElement(primitives.Document, meta, ...pages), printed: drawing.printed }
}
