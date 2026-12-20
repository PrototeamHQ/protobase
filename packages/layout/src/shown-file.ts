import type { ResourceModel } from '@protobase/schema'
import { defineBlock } from './create-node'
import { parseCondition } from './condition'
import type { LayoutChildren, LayoutNode } from './node'
import type { Scope } from './walk'

/**
 * One record of the list around it at a time, such as the files a go waits on, on a focus page: its file field
 * `source` in the viewer for its media type, with a switcher in the bar's `mode` zone that links to each record, and its
 * children in that record, so an `Action` in the bar acts on it. The record's address names the record shown
 * (`?item=<key>`); without one it opens on the first where `next` holds, else the first. After an action on a record
 * where `next` held, it shows the next one after it where `next` holds, saying so in a notice.
 */
export type ShownFileProps = {
  /** The file field of the list's records it shows. */
  source: string
  /** The field each record is named by in the switcher; the file's name when omitted. */
  label?: string
  /** A field shown beside each record's name in the switcher, in its value labels, such as a verdict. */
  detail?: string
  /** An AIP-160 condition over the list's records, such as `isNull(verdict)`: where it opens, and where it moves on to. */
  next?: string
  /**
   * The relation fields of the list's records whose records hold the files a file finds by name, nearest first, such as
   * `['go_id', 'task_id']`: the go's files, then the task's. It reads them with each record, over the view's
   * `.siblings([...])` of `source`.
   */
  siblings?: string[]
  children?: LayoutChildren
}

export const ShownFile = defineBlock<ShownFileProps>('ShownFile', false)

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

const siblingsOf = (node: LayoutNode) => (Array.isArray(node.props.siblings) ? node.props.siblings.filter((name): name is string => typeof name === 'string') : [])

/** The fields of the list's records a `ShownFile` reads itself: its file, its name and detail, and what `next` compares. */
export const shownFileFields = (node: LayoutNode): string[] => {
  if (node.custom || node.type !== 'ShownFile') return []
  const next = text(node.props.next)
  const parsed = next === undefined ? undefined : parseCondition(next)
  return [String(node.props.source), ...[node.props.label, node.props.detail].flatMap((name) => text(name) ?? []), ...(parsed?.ok ? parsed.paths : []), ...siblingsOf(node)]
}

/**
 * What is wrong with a `ShownFile`: it shows a record of the list of records around it, its `source` a file field of
 * them, its `label` and `detail` fields of them, and `next` a condition over their own fields.
 */
export const shownFileProblems = (node: LayoutNode, scope: Scope, models: Record<string, ResourceModel>): string[] => {
  const resource = scope.list?.items === false ? scope.list.resource : undefined
  const model = resource === undefined ? undefined : models[resource]
  if (!model) return ['shows a record of the list around it: put it inside a RelatedList or LinkedRecords']
  const source = String(node.props.source)
  const field = model.fields[source]
  const problems = !field ? [`source: "${source}" is no field of ${model.name}`] : field.type !== 'file' ? [`source: "${source}" is ${field.type}, not a file field`] : []
  for (const prop of ['label', 'detail']) {
    const name = text(node.props[prop])
    if (name !== undefined && !Object.hasOwn(model.fields, name)) problems.push(`${prop}: "${name}" is no field of ${model.name}`)
  }
  // The viewer reads the sibling records by each relation, as a view's `.siblings([...])`
  for (const name of siblingsOf(node)) {
    const relation = Object.hasOwn(model.fields, name) ? model.fields[name]! : undefined
    if (!relation) problems.push(`siblings: "${name}" is no field of ${model.name}`)
    else if (relation.type !== 'relation') problems.push(`siblings: "${name}" is ${relation.type}, not a relation`)
    else if (!relation.filterable) problems.push(`siblings: "${name}" is not filterable, so its records cannot be read by it: mark it .filterable()`)
  }
  const next = text(node.props.next)
  if (next === undefined) return problems
  const parsed = parseCondition(next)
  if (!parsed.ok) return [...problems, `next: not a valid condition: ${parsed.message}`]
  return [...problems, ...parsed.paths.filter((path) => !Object.hasOwn(model.fields, path)).map((path) => `next: "${path}" is no field of ${model.name}`)]
}

/** A `ShownFile` as a caller may see it: none when they cannot read its file, without a name, detail or `next` they cannot read. */
export const pruneShownFile = (node: LayoutNode, model: ResourceModel | undefined): LayoutNode | null => {
  if (!model || !Object.hasOwn(model.fields, String(node.props.source))) return null
  const props = { ...node.props }
  for (const prop of ['label', 'detail']) if (typeof props[prop] === 'string' && !Object.hasOwn(model.fields, props[prop])) delete props[prop]
  // Siblings read by a relation the caller cannot read are left out of the search
  if (Array.isArray(props.siblings)) props.siblings = siblingsOf(node).filter((name) => Object.hasOwn(model.fields, name))
  const next = text(props.next)
  const parsed = next === undefined ? undefined : parseCondition(next)
  if (parsed && (!parsed.ok || !parsed.paths.every((path) => Object.hasOwn(model.fields, path)))) delete props.next
  return { ...node, props }
}
