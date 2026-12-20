import { layout as l } from './layout'
import type { BlockElementModel, JsonValue, LayoutItemModel } from './model'
import { ref } from './refs'

// A view's own record page (`view.recordPage(tree)`) writes the record's items, `l.*`, as blocks inside its
// `RecordMain`: `<RecordSection title="Issue" fields={['title']} />` is `l.section('Issue', [r.title])`, and the tabs of a
// `RecordTabs` are `l.tab`s. The view takes them out of the tree as its layout, built by the same `l.*`, so they are
// checked, pruned per caller and planned as the view's layout always is, and the served tree keeps an empty
// `RecordMain`, which draws the layout.

/** The record items' blocks, by the `l.*` item each one writes. */
export const recordItemBlocks = ['RecordSection', 'SidebarFields', 'Related', 'Group', 'RecordTabs', 'RecordTab', 'RecordMap', 'RecordChart', 'RecordTrend', 'Gallery', 'History', 'Comments', 'RecordThread', 'RecordComposer', 'RecordBlocks'] as const

const itemBlocks: ReadonlySet<string> = new Set(recordItemBlocks)

const elements = (node: BlockElementModel, at: string): BlockElementModel[] =>
  node.children.map((child) => {
    if (typeof child === 'string') throw new Error(`${at}: <${node.type}> holds record items, not text`)
    return child
  })

const isStrings = (value: JsonValue | undefined): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === 'string')

// A prop that names one field, as `l.*` takes it
const fieldOf = (props: Record<string, JsonValue>, name: string, at: string) => {
  const value = props[name]
  if (typeof value !== 'string') throw new Error(`${at}: "${name}" must be a field name`)
  return ref(value)
}

const fieldsOf = (props: Record<string, JsonValue>, name: string, at: string) => {
  const value = props[name]
  if (!isStrings(value)) throw new Error(`${at}: "${name}" must be a list of field names`)
  return value.map(ref)
}

const textOf = (props: Record<string, JsonValue>, name: string, at: string) => {
  const value = props[name]
  if (typeof value !== 'string') throw new Error(`${at}: "${name}" is required, a text`)
  return value
}

// The props besides those named, as `l.*`'s options; the classes go, as an item takes none
// Typed as the `l.*` option it is passed as; the builder and the server's checks of the view check its values
const rest = <T = Record<string, JsonValue>,>(props: Record<string, JsonValue>, ...names: string[]): T => Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'className' && !names.includes(name))) as T

/** The `l.*` items one record item block writes: one, or a `RecordTabs`'s tabs. */
const itemsOf = (node: BlockElementModel, at: string): LayoutItemModel[] => {
  const where = `${at} › <${node.type}>`
  const { props } = node
  const inner = () => elements(node, where).flatMap((child) => itemsOf(child, where))
  switch (node.type) {
    case 'RecordSection':
      return [l.section(textOf(props, 'title', where), fieldsOf(props, 'fields', where), rest(props, 'title', 'fields'))]
    case 'SidebarFields':
      return [l.sidebar(fieldsOf(props, 'fields', where), rest(props, 'fields'))]
    case 'Related':
      return [l.related(textOf(props, 'title', where), rest(props, 'title'))]
    case 'Group':
      return [l.group(textOf(props, 'title', where), inner(), rest(props, 'title'))]
    case 'RecordTabs':
      return elements(node, where).map((tab) => {
        if (tab.type !== 'RecordTab') throw new Error(`${where}: a RecordTabs holds only RecordTab elements, not <${tab.type}>`)
        return itemsOf(tab, where)[0]!
      })
    case 'RecordTab':
      if (!at.endsWith('<RecordTabs>')) throw new Error(`${where}: a RecordTab sits in a RecordTabs`)
      return [l.tab(textOf(props, 'title', where), inner(), rest(props, 'title'))]
    case 'RecordMap':
      return [l.map(textOf(props, 'title', where), { ...rest(props, 'title', 'latitude', 'longitude'), latitude: fieldOf(props, 'latitude', where), longitude: fieldOf(props, 'longitude', where) })]
    case 'RecordChart':
      return [l.chart(textOf(props, 'title', where), rest(props, 'title'))]
    case 'RecordTrend':
      return [l.trend(textOf(props, 'title', where), rest(props, 'title'))]
    case 'Gallery':
      return [l.gallery(textOf(props, 'title', where), { ...rest(props, 'title', 'image'), ...(props.image !== undefined && { image: fieldOf(props, 'image', where) }) })]
    case 'History':
      return [l.history(typeof props.title === 'string' ? props.title : undefined, rest(props, 'title'))]
    case 'Comments':
      return [l.comments(typeof props.title === 'string' ? props.title : undefined, rest(props, 'title'))]
    case 'RecordThread':
      return [l.thread(textOf(props, 'title', where), rest(props, 'title'))]
    case 'RecordComposer':
      return [l.composer(rest(props))]
    case 'RecordBlocks': {
      const [tree, ...more] = elements(node, where)
      if (!tree || more.length > 0) throw new Error(`${where}: a RecordBlocks holds one element, its tree`)
      return [l.blocks(tree, rest(props))]
    }
    default:
      throw new Error(`${where}: a RecordMain holds the record's items, such as RecordSection, Related and RecordTabs, not <${node.type}>`)
  }
}

/**
 * The record items a record page's tree writes in its `RecordMain`, as `l.*` items, and the tree with that
 * `RecordMain` empty; `undefined` items when it writes none. Throws on an item that does not fit, naming where it is,
 * and on a record item outside the `RecordMain` or a second `RecordMain` that holds items.
 */
export const recordPageItems = (tree: BlockElementModel, at: string): { tree: BlockElementModel; items: LayoutItemModel[] | undefined } => {
  let items: LayoutItemModel[] | undefined
  const strip = (node: BlockElementModel, path: string): BlockElementModel => {
    const here = `${path} › <${node.type}>`
    if (node.type === 'RecordMain' && node.children.length > 0) {
      if (items) throw new Error(`${here}: the record's items sit in one RecordMain`)
      items = elements(node, here).flatMap((child) => itemsOf(child, here))
      return { ...node, children: [] }
    }
    if (itemBlocks.has(node.type)) throw new Error(`${here}: <${node.type}> is one of the record's items, which sit in the RecordMain`)
    return { ...node, children: node.children.map((child) => (typeof child === 'string' ? child : strip(child, here))) }
  }
  const stripped = strip(tree, at)
  return { tree: stripped, items }
}
