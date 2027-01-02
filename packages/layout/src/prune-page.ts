import { checkOrderBy, parseOrderBy, type AppAddress, type ReaderValues, type ResourceModel, type RowButtonModel } from '@protobase/schema'
import { addressErrors, followableRowButton, pruneByShape, shapes } from '@protobase/schema/internal'
import { chartFields } from './check-chart'
import { timelineFields } from './check-timeline'
import { edgeConditionFields, edgeConditions } from './graph-edges'
import { compileReadPlan } from './compile-read-plan'
import { threadFields } from './check-conversation'
import { scopedConditionReadable } from './check-condition'
import { readerOnlyHolds } from './reader-show'
import { listModelProblems } from './check-list-models'
import { pathFindings, textChildFindings } from './check-paths'
import { disableProblems, type ActionDisable } from './action-disable'
import { pruneToolCalls, type ToolCallSource } from './check-tool-calls'
import { elementResource, linkPlaceholderError, pageParams } from './check-page'
import { chosenParams } from './page-params'
import { resolveFieldPath } from './field-path'
import { inlineFieldPaths, inlineFieldTypes } from './inline-fields'
import { cardBlockFields, namesManyFields } from './card-blocks'
import { sampledReadFilterErrors } from './sampled-read-filter'
import { resolveScopePath } from './scope-lookup'
import { dataProps, type LayoutChild, type LayoutNode, type LayoutValue } from './node'
import type { PageModel } from './page'
import { columnName, type TableColumn } from './table-columns'
import { treeFieldNames } from './table-tree'
import { pruneDiffNotes } from './diff-notes'
import { isFrameNode } from './frame-node'
import { pruneFrame } from './prune-frame'
import { functionChoicesOf, treeScope } from './form-inputs'
import { functionItemsOf } from './items-input'
import { childScope, innermost, label, mapTree, type Scope } from './walk'
import type { ReadPlan } from './read-plan'
import { pruneShownFile } from './shown-file'

export type CallerAccess = {
  /** The resources the caller can do anything with, as restricted models: hidden fields absent, `readOnly` unless writable. */
  models: Record<string, ResourceModel>
  permissions: Record<string, { create: boolean; update: boolean }>
  /** The named actions in the caller's view of a resource. */
  actions: (resource: string) => ReadonlySet<string>
  /** The resources whose view for the caller opens a create page, which a create link may give values of any name. */
  createPages?: ReadonlySet<string>
  /** The pages the caller gets, by name, which a link or go step to another page leads nowhere for. */
  pages?: ReadonlySet<string>
  /** Whether the caller may call an API function, which an `Image` draws; without it, no image is kept. */
  functions?: (name: string) => boolean
  /** Whether every `Link` is kept, as in a source's dialog, whose links out of the source the app draws as such. */
  anyLinks?: boolean
  /** What the session says of the caller: a `Show` whose condition reads only that, and fails for them, is left out with what it holds unless it has a fallback. */
  reader?: ReaderValues
  /** The page's own actions the caller gets, which an `Action` on no record places. */
  pageActions?: ReadonlySet<string>
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

// A filter's `{{path}}` slots stand in for values, which the page fills in, so its names are what the caller must read, the
// resource and fields of a `related()` term too.
const filterFits = (models: Record<string, ResourceModel>, model: ResourceModel, source: string | undefined) => source === undefined || sampledReadFilterErrors(models, model, source).length === 0

const sortFits = (model: ResourceModel, source: string | undefined) => {
  if (source === undefined) return true
  const parsed = parseOrderBy(source)
  return parsed.ok && checkOrderBy(model, parsed.items).ok
}

const writable = (model: ResourceModel, name: string) => Object.hasOwn(model.fields, name) && !model.fields[name]!.readOnly

// A graph needs its nodes and edges, a node's label and an edge's ends; what else names a field the caller cannot read
// is left out, a node's position whole
// A Show or Switch whose condition is decided for the reader: its fallback never draws for them
const withoutFallback = (node: LayoutNode): LayoutNode => {
  if (node.props.fallback === undefined && node.fallback === undefined) return node
  const { fallback: _gone, ...props } = node.props
  const { fallback: _drawn, ...rest } = node
  return { ...rest, props }
}

const pruneGraph = (node: LayoutNode, { models }: CallerAccess): LayoutNode | null => {
  const nodes = models[String(node.props.nodes)]
  const edges = models[String(node.props.edges)]
  if (!nodes || !edges) return null
  const has = (model: ResourceModel, prop: string) => {
    const name = text(node.props[prop])
    return name === undefined || Object.hasOwn(model.fields, name)
  }
  if (!has(nodes, 'label') || !has(edges, 'source') || !has(edges, 'target')) return null
  if (!filterFits(models, nodes, text(node.props.filter)) || !filterFits(models, edges, text(node.props.edgeFilter))) return null
  const dropped = new Set([
    ...['group', 'status'].filter((prop) => !has(nodes, prop)),
    ...(has(nodes, 'x') && has(nodes, 'y') ? [] : ['x', 'y']),
    ...['edgeLabel', 'edgeStatus'].filter((prop) => !has(edges, prop)),
    ...edgeConditions.filter((prop) => !edgeConditionFields({ ...node, props: { [prop]: node.props[prop] ?? null } }).every((name) => Object.hasOwn(edges.fields, name))),
  ])
  return dropped.size === 0 ? node : { ...node, props: Object.fromEntries(Object.entries(node.props).filter(([name]) => !dropped.has(name))) }
}

// A custom component's props are the project's; the resource it names and the field references in them are the
// framework's, read through the same walker as a view's custom props.
const pruneCustom = (node: LayoutNode, scope: Scope, { models }: CallerAccess): LayoutNode | null => {
  const own = text(node.props.resource)
  if (own !== undefined && !models[own]) return null
  const resource = elementResource(node, scope)
  const readable = (path: string) => resource !== undefined && resolveFieldPath(models, resource, path).ok
  return pruneByShape(dataProps(node), shapes.refs, readable) === undefined ? null : node
}

const prune = (node: LayoutNode, scope: Scope, access: CallerAccess, params: ReadonlySet<string>, chosen: ReadonlySet<string>): LayoutNode | null => {
  if (isFrameNode(node)) {
    const kept = pruneFrame(node, access.models)
    return kept && pruneCustom(kept, scope, access)
  }
  if (node.custom) return pruneCustom(node, scope, access)
  const { models } = access
  const own = text(node.props.resource)
  if (own !== undefined && !models[own]) return null
  const resource = elementResource(node, scope)
  const model = resource === undefined ? undefined : models[resource]
  if (own !== undefined && model && (!filterFits(models, model, text(node.props.filter)) || !sortFits(model, text(node.props.sort)))) return null
  // A `{{path}}` the caller cannot read leaves the element out, as a field they cannot read does, in its props, its
  // text and its fallback's text alike
  if (pathFindings(node, scope, { models, params, chosen }).problems.length > 0) return null
  // A Match keeps its place, empty, as its own text goes: left out, a later one would stand in for it, the wrong branch
  const textFits = (element: LayoutNode) => textChildFindings(element, scope, { models, params }).problems.length === 0
  if (!textFits(node)) {
    if (node.type === 'Match') return { ...node, children: [] }
    // A Show keeps its condition and its fallback, which still draws where the condition does not hold
    const emptied = { ...node, children: [] }
    if (node.type !== 'Show' || node.props.fallback === undefined || !textFits(emptied)) return null
    const kept = prune(emptied, scope, access, params, chosen)
    // One whose fallback the caller never sees, as its condition holds for them, has nothing left to draw
    return kept && (kept.children.length > 0 || kept.props.fallback !== undefined) ? kept : null
  }
  const readable = (name: string) => (innermost(scope) !== undefined || scope.root !== undefined) && resolveScopePath(name, { models, scope, params, mode: 'relations' }).ok
  const conditionFits = (when: unknown) => typeof when === 'string' && scopedConditionReadable(when, { models, scope, params })

  if (inlineFieldTypes.has(node.type)) return inlineFieldPaths(node).every(readable) ? node : null
  // A card block of several fields keeps those the caller can read, as the built-in card's slots do; of one, it needs it
  if (namesManyFields(node)) {
    const kept = cardBlockFields(node).filter(readable)
    return kept.length > 0 ? { ...node, props: { ...node.props, sources: kept } } : null
  }
  // A title goes when the caller cannot read it, and keeps its badge only when they can read that
  if (!node.custom && node.type === 'CardTitle') {
    if (!readable(String(node.props.source))) return null
    const { badge, ...props } = node.props
    return typeof badge === 'string' && !readable(badge) ? { ...node, props } : node
  }
  if (cardBlockFields(node).length > 0) return cardBlockFields(node).every(readable) ? node : null
  switch (node.type) {
    // A list or record the caller cannot read by its target, source, filter or sort is left out, with what it holds
    case 'RelatedList':
    case 'LinkedRecords':
    case 'FieldItems':
    case 'LinkedRecord':
      return listModelProblems(node, scope, { models, params }).length > 0 ? null : node
    case 'Field':
    case 'CodeBlock':
      return readable(String(node.props.source)) ? node : null
    case 'CopyButton':
      return text(node.props.source) === undefined || readable(String(node.props.source)) ? node : null
    // A menu whose every item is left out has nothing to open: a divider is no item
    case 'Menu':
      return node.children.some((child) => typeof child !== 'string' && child.type !== 'MenuDivider') ? node : null
    // A field the caller cannot read is left out; a computed reveal's own read rule answers on its press
    case 'Reveal':
      return node.props.field === undefined || (model !== undefined && Object.hasOwn(model.fields, String(node.props.field))) ? node : null
    // Its notes go when the caller cannot read every field they name, and the patch stays
    case 'Diff':
      return readable(String(node.props.source)) ? pruneDiffNotes(node, scope.list?.resource === undefined ? undefined : models[scope.list.resource]) : null
    case 'Stat':
      return text(node.props.field) === undefined || readable(String(node.props.field)) ? node : null
    case 'Chart':
      return model && chartFields(node).every((name) => Object.hasOwn(model.fields, name)) ? node : null
    case 'Timeline':
      return model && timelineFields(node).every((name) => Object.hasOwn(model.fields, name)) ? node : null
    case 'Graph':
      return pruneGraph(node, access)
    // A thread needs every field of its messages, and drops a status line, working indicator or tool calls the caller
    // cannot read; a composer needs to create one with its text and values.
    case 'Thread': {
      if (!model || !threadFields(node).every((name) => Object.hasOwn(model.fields, name))) return null
      const { status, working, calls, ...props } = node.props
      const keepsStatus = typeof status === 'string' && Object.hasOwn(model.fields, status)
      const keepsWorking = conditionFits(working)
      const keptCalls = calls === undefined ? undefined : pruneToolCalls(calls as unknown as ToolCallSource, models)
      return { ...node, props: { ...props, ...(keepsStatus && { status }), ...(keepsWorking && { working }), ...(keptCalls && { calls: keptCalls }) } }
    }
    case 'Composer': {
      if (!model || resource === undefined || !access.permissions[resource]?.create) return null
      const names = [String(node.props.field), ...Object.keys((node.props.values as Record<string, unknown> | undefined) ?? {})]
      return names.every((name) => writable(model, name)) ? node : null
    }
    // A condition it draws by, read as a Show's is, goes with it for a caller who cannot read it
    case 'Progress':
      return [node.props.value, node.props.max].every((name) => typeof name !== 'string' || readable(name)) && (typeof node.props.failed !== 'string' || conditionFits(node.props.failed)) ? node : null
    case 'Box':
      return typeof node.props.current !== 'string' || conditionFits(node.props.current) ? node : null
    case 'CardRow':
      return typeof node.props.rules !== 'string' || scopedConditionReadable(node.props.rules, { models, scope: childScope(node, scope), params }) ? node : null
    // Columns narrow to what the caller can read, and the tree goes with its parent field; a row button's choice goes when it reads what they cannot or leads where they cannot go.
    case 'Table': {
      if (!model) return node
      const { columns, button, parent, parentKey, ...props } = node.props
      const visible = (columns as TableColumn[] | undefined)?.filter((column) => Object.hasOwn(model.fields, columnName(column))) ?? []
      // A tree whose parent the caller cannot read is a flat table
      const tree = treeFieldNames({ props: { parent, parentKey } }).every((name) => Object.hasOwn(model.fields, name)) ? { ...(parent !== undefined && { parent }), ...(parentKey !== undefined && { parentKey }) } : {}
      // The button was checked when the config loaded, so it is a row button's shape
      const followable = button === undefined ? undefined : followableRowButton(button as RowButtonModel, model, { models, createPages: access.createPages, ...(access.pages && { pages: access.pages }) })
      return { ...node, props: { ...props, ...tree, ...(visible.length > 0 && { columns: visible as LayoutValue }), ...(followable !== undefined && { button: followable as LayoutValue }) } }
    }
    case 'RecordCards': {
      if (!model || own === undefined) return node
      const fields = node.props.fields as string[] | undefined
      const cardActions = node.props.cardActions as string[] | undefined
      const props = {
        ...node.props,
        ...(fields && { fields: fields.filter((name) => resolveFieldPath(models, own, name).ok) }),
        ...(cardActions && { cardActions: cardActions.filter((name) => access.actions(own).has(name)) }),
      }
      return { ...node, props }
    }
    case 'ModalForm':
    case 'InPlaceForm': {
      if (!model || resource === undefined) return null
      const allowed = node.type === 'InPlaceForm' || node.props.mode === 'create' ? access.permissions[resource]?.create : access.permissions[resource]?.update
      if (!allowed) return null
      if (!Object.keys((node.props.values as Record<string, unknown> | undefined) ?? {}).every((name) => writable(model, name))) return null
      const fields = (node.props.fields as string[]).filter((name) => writable(model, name))
      return fields.length > 0 ? { ...node, props: { ...node.props, fields } } : null
    }
    // What the caller cannot read is left out, and what they cannot write shows as a value.
    case 'Settings': {
      if (!model) return null
      const fields = ((node.props.fields as string[] | undefined) ?? []).filter((name) => Object.hasOwn(model.fields, name))
      return fields.length > 0 ? { ...node, props: { ...node.props, fields } } : null
    }
    case 'Action': {
      if (resource === undefined && node.props.resource === undefined) return access.pageActions?.has(String(node.props.name)) ? node : null
      if (resource === undefined || !model || !access.actions(resource).has(String(node.props.name))) return null
      if (!Array.isArray(node.props.disable)) return node
      // An offer of an action the caller does not have goes from its entry: it would enable nothing. A disable they
      // cannot evaluate leaves the button out rather than enabled
      const mine = access.actions(resource)
      const disable = (node.props.disable as unknown as ActionDisable[]).map(({ offer, ...entry }) => (offer === undefined || mine.has(offer) ? { ...entry, ...(offer !== undefined && { offer }) } : entry))
      if (disableProblems(disable, { models, resource, actions: mine }).length > 0) return null
      return { ...node, props: { ...node.props, disable: disable as unknown as LayoutValue } }
    }
    // The bar names only the actions the caller may use; the others are not theirs to see
    case 'FocusActions': {
      const names = scope.root === undefined ? [] : (node.props.names as string[]).filter((name) => access.actions(scope.root!).has(name))
      return names.length > 0 ? { ...node, props: { ...node.props, names } } : null
    }
    // It shows a record of the list around it
    case 'ShownFile':
      return pruneShownFile(node, scope.list?.resource === undefined ? undefined : models[scope.list.resource])
    // A picker shows names the caller may read and links where they may go; a detail they cannot read goes
    case 'SearchPicker': {
      if (!model || !Object.hasOwn(model.fields, String(node.props.label))) return null
      if (node.props.to !== undefined && addressErrors(node.props.to as AppAddress, { models, source: model, createPages: access.createPages, ...(access.pages && { pages: access.pages }) }).length > 0) return null
      const { detail, ...props } = node.props
      return typeof detail === 'string' && !Object.hasOwn(model.fields, detail) ? { ...node, props } : node
    }
    // A fixed picture is anyone's; a function's only for who may call it.
    case 'Image':
      return node.props.function === undefined || access.functions?.(String(node.props.function)) ? node : null
    // A function read only for who may call it, with what draws its answer, a call only for who may join it, and a log
    // for who may call its function
    case 'FileInput': {
      const send = node.props.send as { function?: unknown } | undefined
      return access.functions?.(String(node.props.function)) && (send === undefined || access.functions(String(send.function))) ? node : null
    }
    case 'FunctionData':
    case 'FunctionCall':
    case 'Connect':
    case 'Call':
    case 'LogStream':
      return access.functions?.(String(node.props.function)) ? node : null
    // A form only for who may call its function, or create the records it makes
    case 'Form': {
      const allowed = node.props.call !== undefined ? access.functions?.(String(node.props.call)) : access.permissions[String(node.props.create)]?.create
      if (!allowed) return null
      // Without the function that works out its records, the form has nothing to send
      if (node.props.bodiesFrom !== undefined && !access.functions?.(String(node.props.bodiesFrom))) return null
      // Checks the caller may not call leave the form to the server's own when it is sent
      if (node.props.validate === undefined || access.functions?.(String(node.props.validate))) return node
      const { validate: _validate, ...props } = node.props
      return { ...node, props }
    }
    // Defaults the caller may not read leave the fields as the record's own defaults have them
    case 'CreatePage': {
      // A form that posts to a function the caller may not call has nothing to send
      if (node.props.call !== undefined && !access.functions?.(String(node.props.call))) return null
      // Checks the caller may not call leave the form to the server's own on Create
      const unchecked = node.props.validate !== undefined && !access.functions?.(String(node.props.validate))
      const undefaulted = node.props.defaults !== undefined && !access.functions?.(String(node.props.defaults))
      if (!unchecked && !undefaulted) return node
      const { defaults: _defaults, defaultsQuery: _query, defaultsSeed: _seed, validate: _validate, ...props } = node.props
      const kept = { defaults: node.props.defaults, ...(node.props.defaultsQuery !== undefined && { defaultsQuery: node.props.defaultsQuery }), ...(node.props.defaultsSeed !== undefined && { defaultsSeed: node.props.defaultsSeed }) }
      return { ...node, props: { ...props, ...(!undefaulted && node.props.defaults !== undefined && kept), ...(!unchecked && node.props.validate !== undefined && { validate: node.props.validate }) } }
    }
    // It shows its field, which the caller must read; whether they may write it the record's permissions say where it draws
    case 'EditField':
      return readable(String(node.props.source)) ? node : null
    // On a record page it shows its field, which the caller must read; a create page's are pruned by what they may create
    case 'FieldInput':
      return scope.root === undefined || readable(String(node.props.source)) ? node : null
    // Items a function answers only for who may call it
    case 'ItemsInput': {
      const called = functionItemsOf(node)?.function
      return called === undefined || access.functions?.(called) ? node : null
    }
    // Records to pick only for who may read them
    case 'RecordInput':
      return Object.hasOwn(access.models, String(node.props.resource)) ? node : null
    // Choices a function answers only for who may call it
    case 'Select':
    case 'Checklist': {
      const called = functionChoicesOf(node)?.function
      return called === undefined || access.functions?.(called) ? node : null
    }
    case 'Link': {
      const follows = node.props.to === undefined || access.anyLinks || addressErrors(node.props.to as AppAddress, { models, placeholderError: linkPlaceholderError(models, scope, params), createPages: access.createPages, ...(access.pages && { pages: access.pages }) }).length === 0
      if (!follows) return null
      // A call the caller may not make is left out, and the link goes where it leads by itself
      const via = node.props.via as { function?: unknown } | undefined
      if (via && !access.functions?.(String(via.function))) {
        const { via: _, ...props } = node.props
        return { ...node, props }
      }
      return node
    }
    // A condition the caller cannot read leaves out what it decides; a Switch goes whole, so no later branch stands in.
    // One on the reader alone is decided here: one that fails for them keeps only its fallback, so what it holds never
    // reaches them, and one that holds goes without its fallback, which they never see
    case 'Show': {
      if (!conditionFits(node.props.when)) return null
      const holds = readerOnlyHolds(String(node.props.when), access.reader)
      if (holds === undefined) return node
      if (holds) return withoutFallback(node)
      return node.props.fallback === undefined ? null : { ...node, children: [] }
    }
    // As a Show: a condition the caller cannot read leaves out what it would read again
    case 'Refresh':
      return [node.props.when, node.props.until].every((condition) => condition === undefined || conditionFits(condition)) ? node : null
    case 'Switch': {
      if (!node.children.every((child) => typeof child === 'string' || conditionFits(child.props.when))) return null
      // A Match on the reader alone is decided here: one that fails for them goes, and none after one that holds draws
      const decided = (child: LayoutChild) => (typeof child === 'string' || typeof child.props.when !== 'string' ? undefined : readerOnlyHolds(child.props.when, access.reader))
      const held = node.children.findIndex((child) => decided(child) === true)
      const children = node.children.filter((child, at) => decided(child) !== false && (held === -1 || at <= held))
      // Where one holds, the Switch's fallback, drawn when none does, never shows
      const kept = held === -1 ? node : withoutFallback(node)
      return children.length === node.children.length ? kept : { ...kept, children }
    }
    // A tab whose every element is left out has nothing to show, and tabs without one are left out too.
    case 'Tab':
    case 'Tabs':
      return node.children.length > 0 ? node : null
    // A form's section or step left with no element would be a lone heading; steps without one are left out too
    case 'Section':
    case 'Step':
    case 'Steps':
      return node.children.some((child) => typeof child !== 'string') ? node : null
    // A pin with nothing left behind it is an empty spot; words alone, such as what to photograph there, are something
    case 'Pin':
      return node.children.some((child) => typeof child !== 'string' || child.trim() !== '') ? node : null
    default:
      return node
  }
}

/**
 * The page as one caller may see it, or `undefined` when its roles leave the caller out. Every element that names a
 * resource, field, filter, sort or action the caller cannot use is left out, with what it contains, custom components
 * by their `resource` and field references (`fieldRef`) too, and so is a tab left with nothing in it; table columns and
 * form fields are narrowed to what the caller may read and write. Its read plan is made from what is left. Data still comes from the API, which applies the same
 * access rules (row filters included) to every request.
 */
export const prunePage = (page: PageModel, roles: readonly string[], access: CallerAccess): PageModel | undefined => {
  if (page.roles && !page.roles.some((role) => roles.includes(role))) return undefined
  const pruned = pruneTree(page.tree, access)
  return pruned ? { ...page, ...pruned } : undefined
}

/**
 * A tree as one caller may see it, as `prunePage` leaves it, inside the page's own record of resource `root` on a
 * record page, with the read plan of what is left; `undefined` when nothing is.
 */
export const pruneTree = (tree: LayoutNode, access: CallerAccess, root?: string, data?: readonly string[], item = false): { tree: LayoutNode; reads: ReadPlan } | undefined => {
  const params = pageParams(tree)
  const chosen = chosenParams(tree)
  const scope = treeScope(tree, root, data, item)
  const kept = mapTree(tree, (node, { scope }) => prune(node, scope, access, params, chosen), { path: label(tree), scope })
  // Planned from what is left, so no read names a resource, field or block the caller cannot use; the page check
  // already reported what keeps the whole page from being planned
  return kept ? { tree: kept, reads: compileReadPlan(kept, { models: access.models, ...(root !== undefined && { root }), ...(data && { data }), ...(item && { item }) }).plan } : undefined
}
