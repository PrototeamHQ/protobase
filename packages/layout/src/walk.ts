import { isLayoutNode, type LayoutChild, type LayoutNode, type LayoutValue } from './node'
import { formInputTypes } from './form-input-types'
import { selectOf } from './select-blocks'

/**
 * One context of the stack, as Mustache calls it: the record of a `RecordCard` or `LinkedRecord`, or one of the rows
 * of a `CardRow` or `RecordRepeater`, which `@index`, `@first` and `@last` count. `item` marks an item of an
 * `FieldItems`, a JSON value with no model, so any name may be one of its keys; with `answer`, a `FunctionData`'s answer,
 * whose keys a bare name reads before any record further out. `block` names the element that pushed it, for messages.
 */
export type Frame = { resource?: string; repeated: boolean; item?: true; answer?: true; block: string }

/**
 * The list a `RelatedList`, `LinkedRecords` or `FieldItems` puts around its children, which a
 * `RecordRepeater` or a `Table` without `resource` draws: the records of `resource`, or with `items` a JSON list's items.
 */
export type ListFrame = { resource?: string; items: boolean; block: string }

/**
 * Where an element sits: the records around it, outermost first, `root`, the resource of the page's own record on a
 * page that has one (`@root`), and the list around it, until a record is pushed. A composed page has none.
 */
export type Scope = { stack: readonly Frame[]; root?: string; list?: ListFrame; form?: FormScope }

/**
 * In a dialog, a create page or a page's `Form` (`page`): the names of its inputs, which `@form.<name>` reads, a create
 * page's being its fields, and of its function reads and a form's answer, which `@data.<name>` reads.
 */
export type FormScope = { inputs: ReadonlySet<string>; data: ReadonlySet<string>; page?: true }

export const pageScope: Scope = { stack: [] }

/** The record nearest around an element, if any. */
export const innermost = (scope: Scope): Frame | undefined => scope.stack.at(-1)

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

// What a `Show` draws when its condition fails, its `fallback` prop, as elements
const propFallback = (node: LayoutNode): LayoutNode[] => {
  const given = node.props.fallback
  return (Array.isArray(given) ? given : [given]).filter(isLayoutNode)
}

// A page's form: the names of its inputs, and of its function reads and its answer, from anywhere inside it, a
// `fallback` that draws in place of its element's children among them
const pageFormScope = (node: LayoutNode): FormScope => {
  const inputs = new Set<string>()
  const data = new Set<string>([typeof node.props.answer === 'string' ? node.props.answer : 'answer'])
  const visit = (at: LayoutNode) => {
    for (const child of [...at.children, ...(at.fallback ?? []), ...propFallback(at)]) {
      if (!isLayoutNode(child)) continue
      if (!child.custom && typeof child.props.name === 'string') {
        if (formInputTypes.has(child.type)) inputs.add(child.props.name)
        if (child.type === 'FunctionData' || child.type === 'FunctionCall') data.add(child.props.name)
      }
      // An item's inputs are its own, not the form's
      if (!child.custom && child.type === 'ItemsInput') continue
      visit(child)
    }
  }
  visit(node)
  return { inputs, data, page: true }
}

// A record pushed ends the list around it: a RecordRepeater inside it would draw another list's records
const pushed = (scope: Scope, frame: Frame): Scope => ({ stack: [...scope.stack, frame], ...(scope.root !== undefined && { root: scope.root }), ...(scope.form && { form: scope.form }) })

const listed = (scope: Scope, list: ListFrame): Scope => ({ ...scope, list })

/**
 * The scope of an element's children: a `RecordCard` and a `LinkedRecord` push their record, a block or custom
 * component with `select` the row chosen, a page's `Form` the names of its inputs and answer, a `FunctionData` its answer, a `CardRow` each of its rows, a `RecordRepeater` each record or item of the list around it; a list context puts its list around them.
 */
export const childScope = (node: LayoutNode, scope: Scope): Scope => {
  const block = label(node)
  // A block's `select` draws its children inside the one row chosen, a custom component's too
  const selection = selectOf(node)
  if (selection) return pushed(scope, { resource: selection.resource, repeated: false, block })
  if (node.custom) return scope
  switch (node.type) {
    case 'RecordCard':
    case 'CardRow':
      return pushed(scope, { resource: text(node.props.resource), repeated: node.type === 'CardRow', block })
    case 'LinkedRecord':
      return pushed(scope, { resource: text(node.props.reference), repeated: false, block })
    case 'RelatedList':
    case 'LinkedRecords':
      return listed(scope, { resource: text(node.props.reference), items: false, block })
    case 'FieldItems':
      return listed(scope, { items: true, block })
    case 'Form':
      return { ...scope, form: pageFormScope(node) }
    case 'FunctionData': {
      // Its answer is the record its children read, and `@data.<name>` inside it, outside a form as in one
      const answered = pushed(scope, { repeated: false, item: true, answer: true, block })
      const name = text(node.props.name)
      if (!name || scope.form?.data.has(name)) return answered
      return { ...answered, form: { ...scope.form, inputs: scope.form?.inputs ?? new Set(), data: new Set([...(scope.form?.data ?? []), name]) } }
    }
    case 'ItemsInput': {
      // Each item is the record its children read, and its own inputs are what `@form` reads inside it
      const item = pushed(scope, { repeated: true, item: true, block })
      const own = new Set<string>()
      const visit = (at: LayoutNode) => {
        for (const child of at.children) {
          if (!isLayoutNode(child) || child.custom) continue
          if (formInputTypes.has(child.type) && typeof child.props.name === 'string') own.add(child.props.name)
          if (child.type !== 'ItemsInput') visit(child)
        }
      }
      visit(node)
      return { ...item, form: { ...scope.form, inputs: new Set([...(scope.form?.inputs ?? []), ...own]), data: scope.form?.data ?? new Set() } }
    }
    case 'FunctionCall':
    case 'FileInput':
    case 'Connect':
    case 'Created':
    case 'Answered':
      return pushed(scope, { repeated: false, item: true, answer: true, block })
    case 'ShownFile':
      if (scope.list?.items !== false) return scope
      return pushed(scope, { ...(scope.list.resource !== undefined && { resource: scope.list.resource }), repeated: false, block: scope.list.block })
    // A DataTable's column draws its children once in each row of the list around the table
    case 'RecordRepeater':
    case 'DataColumn':
      if (!scope.list) return scope
      return pushed(scope, { ...(scope.list.resource !== undefined && { resource: scope.list.resource }), repeated: true, ...(scope.list.items && { item: true as const }), block: scope.list.block })
    default:
      return scope
  }
}

/**
 * Whether an `Action` runs on every record of the list around it: it sits in a list of records, outside any
 * `RecordRepeater`, and names no `resource` or the list's own.
 */
export const actsOnList = (node: LayoutNode, scope: Scope) =>
  !node.custom && node.type === 'Action' && scope.list?.resource !== undefined && (node.props.resource === undefined || node.props.resource === scope.list.resource)

/**
 * The scope of the elements in a prop: a `RecordCard`'s header actions belong to its record, a `Graph`'s `node` draws
 * in each of its nodes, others are in the parent's scope.
 */
export const propScope = (node: LayoutNode, scope: Scope): Scope => {
  if (node.custom) return scope
  if (node.type === 'RecordCard') return childScope(node, scope)
  if (node.type === 'Graph') return pushed(scope, { resource: text(node.props.nodes), repeated: true, block: label(node) })
  return scope
}

export type Location = { path: string; scope: Scope }

// A graph is named by its nodes, whose `source` is an edge's field
const named = (node: LayoutNode) => (!node.custom && node.type === 'Graph' ? ['nodes'] : ['resource', 'reference', 'name', 'source'])

// A named tree's use is named by its tree, and an element expanded from one names it too
export const label = (node: LayoutNode) => {
  if (node.tree) return `<${node.tree.name}>`
  const props = named(node).map((prop) => (typeof node.props[prop] === 'string' ? ` ${prop}="${node.props[prop]}"` : '')).join('')
  return `<${node.type}${props}${node.from === undefined ? '' : ` in ${node.from}`}>`
}

const isElements = (value: LayoutValue): value is LayoutNode | LayoutNode[] => isLayoutNode(value) || (Array.isArray(value) && value.length > 0 && value.every(isLayoutNode))

/**
 * Rebuilds the tree bottom-up through `visit`, which sees each element (with its children, element props and fallback
 * already rebuilt) and returns it, a replacement, or `null` to leave it out. Text children are kept as they are.
 */
export const mapTree = (
  node: LayoutNode,
  visit: (node: LayoutNode, at: Location) => LayoutNode | null,
  at: Location = { path: label(node), scope: pageScope },
): LayoutNode | null => {
  const inner = childScope(node, at.scope)
  const slot = propScope(node, at.scope)
  const children = node.children.flatMap((child): LayoutChild[] => {
    if (typeof child === 'string') return [child]
    const mapped = mapTree(child, visit, { path: `${at.path} › ${label(child)}`, scope: inner })
    return mapped ? [mapped] : []
  })
  const props = Object.fromEntries(
    Object.entries(node.props).flatMap(([name, value]): Array<[string, LayoutValue]> => {
      if (!isElements(value)) return [[name, value]]
      const mapped = (Array.isArray(value) ? value : [value]).flatMap((element) => mapTree(element, visit, { path: `${at.path} ${name}={${label(element)}}`, scope: slot }) ?? [])
      if (mapped.length === 0) return []
      return [[name, Array.isArray(value) ? mapped : mapped[0]!]]
    }),
  )
  // A fallback stands in the component's place, so it sits in the component's scope
  const fallback = node.fallback?.flatMap((child): LayoutChild[] => {
    if (typeof child === 'string') return [child]
    const mapped = mapTree(child, visit, { path: `${at.path} fallback={${label(child)}}`, scope: at.scope })
    return mapped ? [mapped] : []
  })
  return visit({ ...node, props, children, ...(fallback && { fallback }) }, at)
}

/** Calls `visit` for every element, fallbacks included, parents first. */
export const walkTree = (node: LayoutNode, visit: (node: LayoutNode, at: Location) => void, at: Location = { path: label(node), scope: pageScope }) => {
  visit(node, at)
  const inner = childScope(node, at.scope)
  const slot = propScope(node, at.scope)
  for (const child of node.children) if (typeof child !== 'string') walkTree(child, visit, { path: `${at.path} › ${label(child)}`, scope: inner })
  for (const [name, value] of Object.entries(node.props)) {
    if (!isElements(value)) continue
    for (const element of Array.isArray(value) ? value : [value]) walkTree(element, visit, { path: `${at.path} ${name}={${label(element)}}`, scope: slot })
  }
  for (const child of node.fallback ?? []) if (typeof child !== 'string') walkTree(child, visit, { path: `${at.path} fallback={${label(child)}}`, scope: at.scope })
}
