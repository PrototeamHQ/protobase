import { childScope, isFormState, mapTree, type LayoutNode, type LayoutValue, type Location } from '@protobase/layout'
import type { ResourceModel } from '@protobase/schema'
import { fillPlaceholders, parseTemplatePath } from '@protobase/schema/internal'

type Models = Readonly<Record<string, ResourceModel>>

/**
 * Every resource's model, in which a slot's name is found, and the caller's, whose fields they may read. On a create
 * page, `form` names the fields a `@form.<name>` may read: every field of the resource, and those the caller may give.
 */
export type SlotModels = { all: Models; readable: Models; form?: { all: ReadonlySet<string>; given: ReadonlySet<string> } }

// The resources of the records around a place, outermost first: the tree's own record, then each a block pushes; an
// item or a function's answer has none, as no model describes it
const contextsAt = (resource: string | undefined, scope: Location['scope']): Array<string | undefined> => [resource, ...scope.stack.map((frame) => (frame.item || frame.answer ? undefined : frame.resource))]

const reads = (models: Models, resource: string, name: string) => Object.hasOwn(models[resource]?.fields ?? {}, name)

// Whether the caller may read the field a slot names, resolved as Handlebars does: `@root.` and `this.` (`../`) read one
// record, a bare name the nearest record that has it. A slot that names no field, such as an item's key, is kept.
const kept = (text: string, contexts: Array<string | undefined>, models: SlotModels) => {
  const path = parseTemplatePath(text)
  if (!path) return true
  // A field shown in the reader's own time, `@local.<format>.<field>`, names that field of the nearest record
  if (path.kind === 'data' && path.variable === 'local') return path.names[1] === undefined || bareKept(path.names[1], contexts, models)
  if (path.kind === 'data' && path.variable === 'form' && models.form) return answerKept(path.names, models.form)
  if (path.kind === 'data') return path.variable !== 'root' || path.names.length === 0 || (contexts[0] !== undefined && reads(models.readable, contexts[0], path.names[0]!))
  const [name] = path.names
  if (name === undefined) return true
  if (path.explicit) {
    const resource = contexts[contexts.length - 1 - path.up]
    return resource === undefined || reads(models.readable, resource, name)
  }
  return bareKept(name, contexts, models)
}

// On a create page, the answer a field of it holds, or what the form says of that field (`@form.errors.<name>`), which
// only a caller who may give the field has. The form's own state, `@form.error`, is anyone's, whatever fields there are.
const answerKept = ([name, of]: readonly string[], { all, given }: NonNullable<SlotModels['form']>) => {
  const field = isFormState(name) ? of : name
  return field === undefined || !all.has(field) || given.has(field)
}

// A bare name reads the nearest record that has it
const bareKept = (name: string, contexts: Array<string | undefined>, models: SlotModels) => {
  for (const resource of contexts.toReversed()) {
    if (resource === undefined) return true
    if (reads(models.all, resource, name)) return reads(models.readable, resource, name)
  }
  return false
}

const isElement = (value: unknown): value is LayoutNode => typeof value === 'object' && value !== null && 'type' in value && 'props' in value

/**
 * A tree of `resource`'s records, or of no record of its own, such as a composed page's, with each `{{slot}}` of a
 * field the caller may not read emptied, each resolved against the record that holds it, so no hidden field's name
 * leaves the server.
 */
export const withoutHiddenSlots = (node: LayoutNode, resource: string | undefined, models: SlotModels): LayoutNode =>
  mapTree(node, (element, at) => {
    const text = (contexts: Array<string | undefined>) => (value: string) => fillPlaceholders(value, (path) => (kept(path, contexts, models) ? `{{${path}}}` : ''))
    const own = text(contextsAt(resource, at.scope))
    const inner = text(contextsAt(resource, childScope(element, at.scope)))
    // Element props were rebuilt in their own scopes already
    const value = (item: unknown): unknown => {
      if (typeof item === 'string') return own(item)
      if (isElement(item)) return item
      if (Array.isArray(item)) return item.map(value)
      if (typeof item === 'object' && item !== null) return Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, value(entry)]))
      return item
    }
    return {
      ...element,
      props: Object.fromEntries(Object.entries(element.props).map(([key, entry]) => [key, value(entry) as LayoutValue])),
      children: element.children.map((child) => (typeof child === 'string' ? inner(child) : child)),
      ...(element.fallback && { fallback: element.fallback.map((child) => (typeof child === 'string' ? own(child) : child)) }),
    }
  }) ?? node
