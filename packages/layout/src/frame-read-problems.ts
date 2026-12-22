import { checkOrderBy, parseOrderBy, type ResourceModel } from '@protobase/schema'
import { frameReadProp } from './frame-reads'
import type { FrameSpec } from './frame-spec'
import type { LayoutNode } from './node'
import { sampledReadFilterErrors } from './sampled-read-filter'

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

const sortErrors = (model: ResourceModel, source: string | undefined): string[] => {
  if (source === undefined) return []
  const parsed = parseOrderBy(source)
  if (!parsed.ok) return parsed.errors.map((error) => error.message)
  const checked = checkOrderBy(model, parsed.items)
  return checked.ok ? [] : checked.errors.map((error) => error.message)
}

/** What keeps one read a frame element declares, `name`, from being read against `models`, each problem naming it. */
export const frameReadProblemsOf = (node: LayoutNode & { frame: FrameSpec }, models: Record<string, ResourceModel>, name: string): string[] => {
  const at = `read "${name}"`
  const resource = String(node.props[name])
  const model = models[resource]
  if (!model) return [`${at}: unknown resource "${resource}"`]
  const fields = node.props[frameReadProp(name, 'fields')]
  const unknown = Array.isArray(fields) ? fields.filter((field) => typeof field !== 'string' || !Object.hasOwn(model.fields, field)) : []
  const filter = text(node.props[frameReadProp(name, 'filter')])
  return [
    ...unknown.map((field) => `${at}: fields: "${String(field)}" is no field of ${resource}`),
    ...(filter === undefined ? [] : sampledReadFilterErrors(models, model, filter).map((error) => `${at}: filter: ${error}`)),
    ...sortErrors(model, text(node.props[frameReadProp(name, 'sort')])).map((error) => `${at}: sort: ${error}`),
  ]
}

/**
 * What keeps each read a frame element declares from being read against `models`, each problem naming the read: a
 * resource or field they do not have, or a filter or sort the API would refuse. A filter takes `related()` terms as a
 * list's does. Against the app's models it stops startup; against a caller's it leaves the frame out for them, or for
 * an optional read leaves that read empty.
 */
export const frameReadProblems = (node: LayoutNode & { frame: FrameSpec }, models: Record<string, ResourceModel>): string[] =>
  (node.frame.reads ?? []).flatMap((name) => frameReadProblemsOf(node, models, name))
