import type { ResourceModel } from '@protobase/schema'
import { parseTemplatePath, templatePlaceholders } from '@protobase/schema/internal'
import { cardBlockFields, cardBlockTypes } from './card-blocks'
import { inlineFieldPaths, inlineFieldTypes } from './inline-fields'
import { defaultSource } from './list-blocks'
import { conditionPaths } from './plan-fields'
import { isLayoutNode, type LayoutChild, type LayoutNode, type LayoutValue } from './node'
import { walkTree } from './walk'

// A tree drawn once per record of a list read the screen already made, such as a sidebar row or a card, with that
// record as `@root`: what it reads of the record that read selects for it, so it reads nothing of its own.

const strings = (value: LayoutValue | undefined): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (typeof value === 'object' && value !== null && !isLayoutNode(value)) return Object.values(value).flatMap(strings)
  return []
}

// The props that name a field of the record as a bare name rather than a `{{path}}` in a text.
const fieldProps = (node: LayoutNode): string[] => {
  if (node.type === 'Field') return typeof node.props.source === 'string' ? [node.props.source] : []
  if (inlineFieldTypes.has(node.type)) return inlineFieldPaths(node)
  if (node.type === 'Progress') return [node.props.value, node.props.max].filter((value): value is string => typeof value === 'string')
  // A list tied to the record reads the field it is tied by, the record's `id` unless it names another
  if (node.type === 'ReferenceManyField') return [typeof node.props.source === 'string' ? node.props.source : defaultSource]
  if (node.type === 'ReferenceArrayField') return typeof node.props.source === 'string' ? [node.props.source] : []
  // A Stat of the record's own field, not a count of another resource, reads that field
  if (node.type === 'Stat' && node.props.resource === undefined) return typeof node.props.field === 'string' ? [node.props.field] : []
  return cardBlockFields(node)
}

const fieldPropNames: Record<string, readonly string[]> = { Field: ['source'], Progress: ['value', 'max'], ReferenceManyField: ['source'], ReferenceArrayField: ['source'], Stat: ['field'] }

/** The paths an element reads, each as written: its fields, its condition's and its texts' placeholders. */
export const ownTreePaths = (node: LayoutNode, isField: (name: string) => boolean) => {
  const named = inlineFieldTypes.has(node.type) ? ['source', 'to'] : cardBlockTypes.has(node.type) ? ['source', 'sources'] : (fieldPropNames[node.type] ?? [])
  const { when, ...rest } = node.props
  const condition = typeof when === 'string' ? conditionPaths(when, isField) : undefined
  const texts = Object.entries(rest).flatMap(([name, value]) => (named.includes(name) ? [] : strings(value)))
  return [...fieldProps(node), ...(condition ? [...condition.paths, ...condition.stored] : []), ...[...texts, ...node.children.filter((child) => typeof child === 'string')].flatMap(templatePlaceholders)]
}

/** The record's field a path names, when it names one of its own: `status`, `this.status` or `@root.status`. */
export const ownName = (path: string) => {
  const parsed = parseTemplatePath(path)
  if (!parsed || parsed.names.length !== 1) return
  if (parsed.kind === 'data') return parsed.variable === 'root' ? parsed.names[0] : undefined
  return parsed.up === 0 ? parsed.names[0] : undefined
}

/** The resources a condition of the element counts, which no record holds. */
export const ownTreeCounts = (node: LayoutNode, isField: (name: string) => boolean) => (typeof node.props.when === 'string' ? conditionPaths(node.props.when, isField).counts : [])

/** The fields of `model` a tree reads of its record, which the list read selects for it. */
export const ownTreeFields = (tree: LayoutNode, model: ResourceModel): string[] => {
  const isField = (name: string) => Object.hasOwn(model.fields, name)
  const names = new Set<string>()
  walkTree(tree, (node) => {
    for (const written of ownTreePaths(node, isField)) {
      const name = ownName(written)
      if (name !== undefined && isField(name)) names.add(name)
    }
  })
  return [...names]
}

// A `Show`'s or `Switch`'s `fallback` counts as content
const hasFallback = (node: LayoutNode) => node.props.fallback !== undefined && node.props.fallback !== ''

/**
 * The tree without the `containers`, and the `Show`s and `Switch`es without a fallback, left with nothing in them;
 * `undefined` when nothing is left.
 */
export const withoutEmpty = (node: LayoutNode, containers: ReadonlySet<string>): LayoutNode | undefined => {
  const children = node.children.flatMap((child): LayoutChild[] => {
    if (typeof child === 'string') return [child]
    const kept = withoutEmpty(child, containers)
    return kept ? [kept] : []
  })
  const props = Object.fromEntries(
    Object.entries(node.props).flatMap(([name, value]): Array<[string, LayoutValue]> => {
      if (!isLayoutNode(value) && !(Array.isArray(value) && value.length > 0 && value.every(isLayoutNode))) return [[name, value]]
      const kept = (Array.isArray(value) ? value : [value]).flatMap((element) => withoutEmpty(element, containers) ?? [])
      if (kept.length === 0) return []
      return [[name, Array.isArray(value) ? kept : kept[0]!]]
    }),
  )
  const pruned = { ...node, props, children }
  const holder = containers.has(node.type) || ((node.type === 'Show' || node.type === 'Switch') && !hasFallback(pruned))
  if (!node.custom && holder && children.length === 0) return
  return pruned
}
