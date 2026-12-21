import { pointerOf } from '../element-at'
import { isLayoutNode, type LayoutChild, type LayoutNode, type LayoutValue } from '../node'
import { isInlineChild } from '../inline-fields'
import { pageParamValues } from '../page-params'
import { fillText, valueText } from '@protobase/schema/internal'
import { fillProps, scopeValue } from '../scope-values'
import { withShownLines } from '../shown-lines'
import { formatMessage, formatText, isTrans } from '../translations'
import { selectOf } from '../select-blocks'
import { childScope, pageScope, propScope, walkTree } from '../walk'
import { textForms } from './forms'
import { itemRecord, listOf, referencedRecord } from './list-records'
import { recordValue } from './record-value'
import { blocks, escapeMarkdown } from './markdown'
import { childrenText, type TextForm, type TextOptions } from './text-form'

// A `Text`, a `Link` and a `Summary` are one line: everything they hold runs on.
const holdsOneLine = (node: LayoutNode) => !node.custom && (node.type === 'Text' || node.type === 'Link' || node.type === 'Summary')

const isElements = (value: LayoutValue): value is LayoutNode | LayoutNode[] => isLayoutNode(value) || (Array.isArray(value) && value.length > 0 && value.every(isLayoutNode))

// What sits inside a record card holds a record of its own, which the text does not have, so it reads no record
const scoped = (options: TextOptions, inRecord: boolean): TextOptions => (inRecord ? { ...options, record: undefined, fields: undefined } : options)

// A custom component reads as its fallback where it declares one, else as what it holds
const customForm: TextForm = (context) => childrenText(context.fallback ? { ...context, children: context.fallback } : context)

const formOf = (node: LayoutNode, options: TextOptions): TextForm => options.forms?.[node.type] ?? (node.custom ? customForm : textForms[node.type]) ?? childrenText

/** A child and its place in the tree. */
type Placed = { child: LayoutChild; at: string }

const placed = (children: LayoutChild[], at: string, place: string): Placed[] => children.map((child, index) => ({ child, at: pointerOf(at, place, index) }))

// A text child with its `{{path}}`s filled from the record around the tree and the page's parameters, as a prop's are
const filledText = (text: string, options: TextOptions) => {
  if (!text.includes('{{')) return text
  const scope = { stack: options.record ? [{ record: options.record }] : [], ...(options.params && { params: options.params }) }
  return fillText(text, (path) => valueText(scopeValue(scope, path)))
}

/** The text of each child, a run of inline children joined into one part; `list` is the list around them, if any. */
const partsOf = (children: Placed[], options: TextOptions, oneLine: boolean, list?: unknown[]): string[] => {
  const parts: string[] = []
  let runOn = false
  for (const { child, at } of children) {
    const text = typeof child === 'string' ? escapeMarkdown(filledText(child, options)) : render(child, options, list, at)
    // Text, links, `Text as="span"` and field components run on in one line, as the web draws them; other elements stand alone
    const inline = oneLine || isInlineChild(child)
    if (inline && runOn) parts[parts.length - 1] += text
    else parts.push(text)
    runOn = inline
  }
  return parts
}

// A RecordRepeater reads as its children once per record of the list around it, each in that record; while the text
// does not have the list, once without a record, as a field reads as its label alone
const iterate = (children: Placed[], options: TextOptions, list: unknown[] | undefined) => {
  if (list === undefined) return blocks(partsOf(children, { ...options, record: undefined, fields: undefined }, false))
  return blocks(list.map((item) => blocks(partsOf(children, { ...options, record: itemRecord(item), fields: undefined }, false))))
}

// A DataTable reads as a Markdown table: its columns' labels, then a row for each record of the list around it, each
// cell its column's children in that record on one line; while the text does not have the list, one row without a record
const dataTable = (node: LayoutNode, at: string, options: TextOptions, list: unknown[] | undefined) => {
  const columns = placed(node.children, at, 'children').flatMap(({ child, at: column }) => (isLayoutNode(child) && !child.custom && child.type === 'DataColumn' ? [{ node: propTexts(child, options), at: column }] : []))
  if (columns.length === 0) return ''
  const cell = (text: string) => text.replace(/\s*\n+\s*/g, ' ').replace(/\|/g, '\\|')
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`
  const rows = (list ?? [undefined]).map((item) => {
    const inRow = { ...options, record: item === undefined ? undefined : itemRecord(item), fields: undefined }
    return line(columns.map((column) => cell(partsOf(placed(column.node.children, column.at, 'children'), inRow, true).join(' '))))
  })
  return [line(columns.map((column) => cell(escapeMarkdown(String(column.node.props.label))))), line(columns.map(() => '---')), ...rows].join('\n')
}

// A ShownFile reads as each record of the list around it: its file's name, with its detail, over its children in it,
// since a text shows every file at once; while the text does not have the list, its children once without a record
const shownFiles = (node: LayoutNode, children: Placed[], options: TextOptions, list: unknown[] | undefined) => {
  if (list === undefined) return blocks(partsOf(children, { ...options, record: undefined, fields: undefined }, false))
  const { source, detail } = node.props
  return blocks(
    list.map((item) => {
      const record = itemRecord(item)
      const file = record?.[String(source)]
      const name = typeof file === 'object' && file !== null && 'name' in file ? String(file.name) : ''
      const shown = typeof detail === 'string' && record ? valueText(recordValue(record, detail)) : ''
      const line = shown === '' ? name : `${name}: ${shown}`
      return blocks([escapeMarkdown(line), ...partsOf(children, { ...options, record, fields: undefined }, false)])
    }),
  )
}

// A CardRow's records, when the caller read them: its children read once per record, a part each
const cardsOf = (node: LayoutNode, options: TextOptions, at: string) => (!node.custom && node.type === 'CardRow' ? options.records?.(node, options.record, at) : undefined)

// The record the children of a LinkedRecord, a RecordCard or a block's `select` read, when the caller read it; none otherwise
const childOptions = (node: LayoutNode, options: TextOptions, at: string): TextOptions => {
  if (selectOf(node) || (!node.custom && (node.type === 'LinkedRecord' || node.type === 'RecordCard'))) {
    const record = referencedRecord(node, options, at)
    return { ...options, record, fields: undefined }
  }
  return scoped(options, childScope(node, pageScope).stack.length > 0)
}

const isObject = (value: unknown): value is Record<string, LayoutValue> => typeof value === 'object' && value !== null && !Array.isArray(value)

// Each <Trans> in a block's props as its text, so the block's form reads a `title` or a `label` as any text
const propTexts = (node: LayoutNode, options: TextOptions): LayoutNode =>
  node.custom || !Object.values(node.props).some(isTrans)
    ? node
    : { ...node, props: Object.fromEntries(Object.entries(node.props).map(([name, value]) => [name, isTrans(value) ? formatText(options.texts, String(value.props.i18nKey), isObject(value.props.values) ? value.props.values : {}) : value])) }

const render = (unfilled: LayoutNode, options: TextOptions, around: unknown[] | undefined, at: string): string => {
  // Its `{{path}}`s read the record around the tree, the only one the text has, and the page's parameters; others read as empty
  const scope = { stack: options.record ? [{ record: options.record }] : [], ...(options.params && { params: options.params }) }
  // A text that follows state reads as the line that holds on what the text has, the first without a condition otherwise
  const node = propTexts(withShownLines(fillProps(unfilled, scope), scope), options)
  // A <Trans> reads as its message in the reader's language, each tag as its element with the tag's text in it
  if (!node.custom && node.type === 'Trans') {
    const components = isObject(node.props.components) ? node.props.components : {}
    // A tag's text is already Markdown, the message's own text not yet; the element a tag draws escapes the text in it
    const isMarkdown = (part: unknown): part is { markdown: string } => typeof part === 'object' && part !== null && 'markdown' in part
    const plain = (part: unknown) => (isMarkdown(part) ? part.markdown : escapeMarkdown(String(part)))
    const tags = Object.fromEntries(
      Object.entries(components).flatMap(([tag, element]) => (isLayoutNode(element) ? [[tag, (chunks: unknown[]) => ({ markdown: render({ ...element, children: [...element.children, chunks.map((part) => (isMarkdown(part) ? part.markdown : String(part))).join('')] }, options, around, at) })]] : [])),
    )
    const formatted = formatMessage(options.texts, String(node.props.i18nKey), isObject(node.props.values) ? node.props.values : {}, tags)
    return (Array.isArray(formatted) ? formatted : [formatted]).map(plain).join('')
  }
  if (!node.custom && node.type === 'RecordRepeater') return iterate(placed(node.children, at, 'children'), options, around).trim()
  if (!node.custom && node.type === 'DataTable') return dataTable(node, at, options, around)
  // A DataTable's column reads in its table; alone, as a RecordRepeater does
  if (!node.custom && node.type === 'DataColumn') return iterate(placed(node.children, at, 'children'), options, around).trim()
  if (!node.custom && node.type === 'ShownFile') return shownFiles(node, placed(node.children, at, 'children'), options, around).trim()
  // A list context puts its list around its children; other elements pass on the one around them
  const listed = listOf(node, options, at)
  const list = listed ?? (childScope(node, pageScope).stack.length > 0 ? undefined : around)
  const inner = childOptions(node, options, at)
  // A RecordCard's header actions sit in its record, as its children do
  const slotOptions = !node.custom && node.type === 'RecordCard' ? inner : scoped(options, propScope(node, pageScope).stack.length > 0)
  const slots = Object.fromEntries(
    Object.entries(node.props).flatMap(([name, value]) => (isElements(value) ? [[name, (Array.isArray(value) ? value : [value]).map((element, index) => render(element, slotOptions, undefined, pointerOf(at, 'props', name, ...(Array.isArray(value) ? [index] : []))))]] : [])),
  )
  // A custom component's fallback draws in its place, so it reads the list around it, even where its `select` gives its
  // children a record of their own
  const fallback = node.fallback && partsOf(placed(node.fallback, at, 'fallback'), options, false, listed ?? around)
  // A Switch's children are Matches, one part each, so its text form finds the one it draws by its place
  const all = placed(node.children, at, 'children')
  const own = !node.custom && node.type === 'Switch' ? all.filter(({ child }) => typeof child !== 'string') : all
  // A block's `select` children draw nothing while no row is chosen, or the text does not have it
  const drawn = selectOf(node) && !inner.record ? [] : own
  const cards = cardsOf(node, options, at)
  const children = cards ? cards.map((card) => iterate(drawn, options, [card])) : partsOf(drawn, inner, holdsOneLine(node), list)
  return formOf(node, options)({ node, at, children, slots, ...(fallback && { fallback }), ...(around && { around }), options }).trim()
}

/**
 * The Markdown text of a layout tree, for clients that draw no blocks and for MCP clients and LLMs. One pass, children
 * first: each element's text form gets its children's text already rendered, so a container needs no form of its own.
 * `options.forms` adds or replaces forms by block type; `options.params` are the parameters the page's address gives,
 * which its `SelectInput`s hold to their choices.
 */
// The built-in block types a tree holds anywhere
const placedTypes = (node: LayoutNode): ReadonlySet<string> => {
  const types = new Set<string>()
  walkTree(node, (element) => {
    if (!element.custom) types.add(element.type)
  })
  return types
}

export const renderText = (node: LayoutNode, options: TextOptions = {}): string => render(node, { ...options, params: pageParamValues(node, options.params), placed: placedTypes(node), render: renderText }, undefined, '')
