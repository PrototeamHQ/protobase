import type { ResourceModel } from '@protobase/schema'
import { treeUseType } from './create-node'
import { resolveFieldPath } from './field-path'
import { treeScope } from './form-inputs'
import { isLayoutNode, type LayoutChild, type LayoutNode, type LayoutValue, type NamedTreeModel } from './node'
import { fillChildren, valueProblems, type TreeValues } from './tree-props'
import { childScope, innermost, label, propScope, type Location, type Scope } from './walk'

// The server replaces each use of a named tree with the tree's body, filled with the use's props, before it checks,
// plans and prunes the config: what it serves holds built-in blocks only. Each use is checked where it sits, against
// the context, fields and props its tree declares.

/** The named trees the config reaches, by name, as the server gathers them. */
export type TreeRegistry = ReadonlyMap<string, NamedTreeModel>

export type ExpandInput = { models: Record<string, ResourceModel>; trees: TreeRegistry; root?: string }

const isUse = (node: LayoutNode) => node.type === treeUseType && node.tree !== undefined

const isObject = (value: LayoutValue | undefined): value is { [key: string]: LayoutValue } => typeof value === 'object' && value !== null && !Array.isArray(value)

const isElements = (value: LayoutValue): value is LayoutNode | LayoutNode[] => isLayoutNode(value) || (Array.isArray(value) && value.length > 0 && value.every(isLayoutNode))

// Whether a tree holds a use anywhere: its elements, those of its props, a use's own values and its fallback
const holdsUse = (value: LayoutValue | LayoutChild[]): boolean => {
  if (isLayoutNode(value)) return isUse(value) || Object.values(value.props).some(holdsUse) || value.children.some(holdsUse) || (value.fallback ?? []).some(holdsUse)
  if (Array.isArray(value)) return value.some(holdsUse)
  return isObject(value) && Object.values(value).some(holdsUse)
}

/** Every named tree `tree` reaches: those it uses, the values of their props and their bodies, outermost first. */
export const treesIn = (tree: LayoutNode): NamedTreeModel[] => {
  const found: NamedTreeModel[] = []
  const seen = new Set<NamedTreeModel>()
  const visit = (value: LayoutValue | LayoutChild[]) => {
    if (isLayoutNode(value)) {
      if (value.tree && !seen.has(value.tree)) {
        seen.add(value.tree)
        found.push(value.tree)
        visit(value.tree.body)
      }
      Object.values(value.props).forEach(visit)
      value.children.forEach(visit)
      ;(value.fallback ?? []).forEach(visit)
    } else if (Array.isArray(value)) value.forEach(visit)
    else if (isObject(value)) Object.values(value).forEach(visit)
  }
  visit(tree)
  return found
}

// The resource of the record a use sits in: the nearest pushed, else the page's own
const recordResource = (scope: Scope) => (scope.stack.length > 0 ? innermost(scope)?.resource : scope.root)

const hasRecord = (scope: Scope) => scope.stack.length > 0 || scope.root !== undefined

// What is wrong with a use where it sits: a context its tree needs that is not there, a field the record lacks, and its props
const useProblems = (model: NamedTreeModel, values: TreeValues, scope: Scope, models: Record<string, ResourceModel>): string[] => {
  const problems = valueProblems(model, values)
  if (model.needs === 'record' && !hasRecord(scope)) problems.push(`${model.name} needs a record around it`)
  if (model.needs === 'list' && !scope.list) problems.push(`${model.name} needs a list around it, such as a RelatedList's`)
  if (model.needs === 'form' && !scope.form) problems.push(`${model.name} needs a form around it, a dialog's or a create page's`)
  const resource = recordResource(scope)
  const fieldProps = Object.entries(model.props).flatMap(([name, { kind }]) => (kind === 'field' && typeof values[name] === 'string' ? [values[name]] : []))
  for (const field of [...model.fields, ...fieldProps]) {
    if (resource === undefined) {
      if (hasRecord(scope) || model.needs === 'record') continue
      problems.push(`${model.name} reads the field "${field}", but no record is around it`)
      continue
    }
    const resolved = resolveFieldPath(models, resource, field)
    if (!resolved.ok) problems.push(`${model.name} reads "${field}": ${resolved.message}`)
  }
  return problems
}

// `origin` holds the elements a use's caller gave it, each with the trees in use where the caller stands, so they expand
// in the place the body puts them, its record around them, yet count no tree of that body as their own
type Expansion = { input: ExpandInput; problems: string[]; using: readonly string[]; origin: Map<LayoutNode, readonly string[]> }

// One element, or what a use expands to: its body's elements and text, the first element marked with the tree's name
const expandChild = (node: LayoutNode, at: Location, given: Expansion): LayoutChild[] => {
  const state = given.origin.has(node) ? { ...given, using: given.origin.get(node)! } : given
  if (!isUse(node)) return [expandElement(node, at, state)]
  const name = typeof node.props.name === 'string' ? node.props.name : node.tree!.name
  const model = state.input.trees.get(name) ?? node.tree!
  if (state.using.includes(name)) {
    state.problems.push(`${at.path}: ${name} uses itself, through ${[...state.using.slice(state.using.indexOf(name)), name].join(' › ')}`)
    return []
  }
  const values = (isObject(node.props.props) ? node.props.props : {}) as TreeValues
  const problems = useProblems(model, values, at.scope, state.input.models)
  if (problems.length > 0) {
    state.problems.push(...problems.map((problem) => `${at.path}: ${problem}`))
    return []
  }
  // The elements the caller gives are the caller's: a wrapper may hold a use of itself
  // An element forwarded on from a caller further out keeps that caller's
  for (const value of Object.values(values)) for (const item of [value].flat()) if (isLayoutNode(item) && !state.origin.has(item)) state.origin.set(item, state.using)
  const inner = { ...state, using: [...state.using, name] }
  return fillChildren(model.body, values).flatMap((child) => {
    if (typeof child === 'string') return [child]
    return expandChild(child, { path: `${at.path} › ${label(child)}`, scope: at.scope }, inner).map((expanded) => (typeof expanded === 'string' ? expanded : { ...expanded, from: name }))
  })
}

// Several elements where one stands, as a record prop's are, sit in a Box
const one = (children: LayoutChild[]): LayoutNode | undefined => {
  if (children.length === 0) return
  const [only] = children
  return children.length === 1 && typeof only === 'object' ? only : { type: 'Box', props: {}, children }
}

// A prop's value with the uses anywhere in it expanded, its lists and objects kept as they are: a use among a list's
// items gives its elements in its place, and one standing alone its one element, or a Box of several
const expandValue = (value: LayoutValue | undefined, at: Location, state: Expansion): LayoutValue | undefined => {
  if (value === undefined || value === null || typeof value !== 'object') return value
  if (isLayoutNode(value)) return isUse(value) ? one(expandChild(value, at, state)) : expandElement(value, at, state)
  if (Array.isArray(value)) return value.flatMap((item): LayoutValue[] => (isLayoutNode(item) && isUse(item) ? expandChild(item, at, state) : [expandValue(item, at, state) ?? null]))
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, expandValue(item, at, state) ?? null]))
}

// An element with the uses in its children, element props and fallback expanded; itself when it holds none
const expandElement = (node: LayoutNode, at: Location, state: Expansion): LayoutNode => {
  if (!holdsUse(node)) return node
  const inner = childScope(node, at.scope)
  const slot = propScope(node, at.scope)
  const list = (items: readonly LayoutChild[], scope: Scope, place: (child: LayoutNode) => string) =>
    items.flatMap((child) => (typeof child === 'string' ? [child] : expandChild(child, { path: place(child), scope }, state)))
  const props = Object.fromEntries(
    Object.entries(node.props).flatMap(([name, value]): Array<[string, LayoutValue]> => {
      // Plain data may hold uses too, such as a component's options={{ content: <Named /> }}
      if (!isElements(value)) return [[name, expandValue(value, { path: `${at.path} ${name}`, scope: slot }, state) ?? null]]
      const expanded = list(Array.isArray(value) ? value : [value], slot, (element) => `${at.path} ${name}={${label(element)}}`)
      const elements = expanded.filter((child): child is LayoutNode => typeof child !== 'string')
      if (Array.isArray(value)) return elements.length > 0 ? [[name, elements]] : []
      const single = one(expanded)
      return single ? [[name, single]] : []
    }),
  )
  const children = list(node.children, inner, (child) => `${at.path} › ${label(child)}`)
  const fallback = node.fallback && list(node.fallback, at.scope, (child) => `${at.path} fallback={${label(child)}}`)
  return { ...node, props, children, ...(fallback && { fallback }) }
}

/**
 * `tree` with every use of a named tree replaced by the tree's body, inside the page's own record of resource `root`
 * on a record page, and the problems of the uses, each at its place. A tree that uses none is returned as it is.
 */
export const expandTrees = (tree: LayoutNode, input: ExpandInput): { tree: LayoutNode; problems: string[] } => {
  if (!holdsUse(tree)) return { tree, problems: [] }
  const state: Expansion = { input, problems: [], using: [], origin: new Map() }
  const expanded = one(expandChild(tree, { path: label(tree), scope: treeScope(tree, input.root) }, state))
  return { tree: expanded ?? { type: 'Box', props: {}, children: [] }, problems: state.problems }
}

const sameTree = (one: NamedTreeModel, other: NamedTreeModel) => one === other || JSON.stringify(one) === JSON.stringify(other)

/**
 * The named trees `trees` reach, by name. Throws when two of them share a name, a plugin's too, naming the files that
 * declare them.
 */
export const treeRegistry = (trees: readonly LayoutNode[]): TreeRegistry => {
  const registry = new Map<string, NamedTreeModel>()
  const problems: string[] = []
  for (const model of trees.flatMap(treesIn)) {
    const known = registry.get(model.name)
    if (!known) registry.set(model.name, model)
    else if (!sameTree(known, model)) problems.push(`Two named trees are called "${model.name}": one in ${known.file}, one in ${model.file}`)
  }
  if (problems.length > 0) throw new Error(`The named trees need names of their own:\n${[...new Set(problems)].map((problem) => `  - ${problem}`).join('\n')}`)
  return registry
}
