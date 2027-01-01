import type { FlowStep, ResourceModel } from '@protobase/schema'
import { bodyPaths } from '@protobase/schema/internal'
import type { DialogModel } from './dialog'
import { isLayoutNode, type LayoutNode } from './node'
import { isItemsInput, walkOwnForm } from './items-input'
import { walkTree } from './walk'

// A `RecordInput` with `can` offers only the records its reader may do that on, and nothing in the browser holds a
// request to it: each function or relation its form sends it to must refuse the others itself.

/** The records a query or body field takes: those of `resource` the caller may do `can` on. */
export type PickRule = { resource: string; can: string }

/** The `picks` of an API function, by query or body field; undefined for one without. */
export type PicksOf = (functionName: string) => Readonly<Partial<Record<string, PickRule>>> | undefined

/** What a form sends, and the picks what it is sent to checks. A body that is not given holds every input by its name. */
type Sent = { to: string; body?: unknown; picks: Readonly<Partial<Record<string, PickRule>>> }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const isNarrowed = (node: LayoutNode) => !node.custom && node.type === 'RecordInput' && typeof node.props.can === 'string'

const fieldsHolding = (body: unknown, name: string) =>
  body === undefined ? [name] : isObject(body) ? Object.keys(body).filter((key) => bodyPaths({ [key]: body[key] }).some((path) => path === `@form.${name}` || path.startsWith(`@form.${name}.`))) : []

// What a block calls while the form is filled in: itself, such as a `FunctionData`, or by a prop, such as an input's `choices`.
const callsIn = (value: unknown): Record<string, unknown>[] => {
  if (Array.isArray(value)) return value.flatMap(callsIn)
  if (!isObject(value) || isLayoutNode(value)) return []
  return [...(typeof value.function === 'string' ? [value] : []), ...Object.values(value).flatMap(callsIn)]
}

const sentByBlocks = (tree: LayoutNode, picksOf: PicksOf) => {
  const sent: Sent[] = []
  walkTree(tree, (node) => {
    if (node.custom) return
    for (const call of callsIn(node.props)) {
      for (const body of [call.query, call.body]) if (isObject(body)) sent.push({ to: `the function "${call.function}"`, body, picks: picksOf(String(call.function)) ?? {} })
    }
  })
  return sent
}

const inputProblems = (node: LayoutNode, sent: readonly Sent[]) => {
  const { name, resource, can } = node.props as { name: string; resource: string; can: string }
  const input = `<RecordInput name="${name}" can="${can}">`
  const held = sent.flatMap(({ to, body, picks }) => fieldsHolding(body, name).map((field) => ({ to, field, rule: Object.hasOwn(picks, field) ? picks[field] : undefined })))
  if (held.length === 0) return [`${input} is sent nowhere that refuses the records it leaves out: send it in a query or body field of its own`]
  return held
    .filter(({ rule }) => rule?.resource !== resource || rule.can !== can)
    .map(({ to, field, rule }) => `${input}: ${to} takes ${rule ? `records of "${rule.resource}" by "${rule.can}"` : 'any record'} as "${field}"; let it refuse those the input leaves out, with picks of { resource: '${resource}', can: '${can}' }`)
}

const treeProblems = (tree: LayoutNode, sent: readonly Sent[]) => {
  const own: LayoutNode[] = []
  const items: LayoutNode[] = []
  walkOwnForm(tree, (node) => {
    if (isNarrowed(node)) own.push(node)
    if (isItemsInput(node)) walkTree(node, (inside) => void (isNarrowed(inside) && items.push(inside)))
  })
  return [...own.flatMap((node) => inputProblems(node, sent)), ...items.map((node) => `<RecordInput name="${node.props.name}" can="${node.props.can}"> is in an ItemsInput, whose items no function or relation checks by role`)]
}

/** The `.picks()` of a resource's relations, by field. */
const relationPicks = (model: ResourceModel | undefined): Record<string, PickRule> =>
  Object.fromEntries(Object.values(model?.fields ?? {}).flatMap(({ name, relation }) => (relation?.picks ? [[name, { resource: relation.resource, can: relation.picks.can }]] : [])))

/** Each `RecordInput` with `can` of a page's `Form` whose function or created records take a record it does not offer. */
export const formPickProblems = (form: LayoutNode, models: Record<string, ResourceModel>, picksOf: PicksOf): string[] => {
  const { call, create, body, bodiesFrom } = form.props
  const sent: Sent[] = [
    ...(typeof call === 'string' ? [{ to: `the function "${call}"`, ...(body !== undefined && { body }), picks: picksOf(call) ?? {} }] : []),
    // What a function works the bodies out of says nothing of the field a pick ends up in
    ...(typeof create === 'string' && bodiesFrom === undefined ? [{ to: `the resource "${create}"`, body: body ?? {}, picks: relationPicks(models[create]) }] : []),
  ]
  return treeProblems(form, [...sent, ...sentByBlocks(form, picksOf)])
}

/** The same for the dialogs a flow opens, whose inputs the bodies of its calls and of their buttons' calls hold. */
export const flowPickProblems = (steps: readonly FlowStep[], dialogs: readonly DialogModel[], picksOf: PicksOf): string[] => {
  const calls = steps.flatMap((step) => ('dialog' in step ? (step.buttons ?? []).flatMap((button) => button.calls) : 'call' in step ? [step] : []))
  const sent = calls.map((call): Sent => ({ to: `the function "${call.call}"`, body: call.body ?? {}, picks: picksOf(call.call) ?? {} }))
  const opened = new Set(steps.flatMap((step) => ('dialog' in step ? [step.dialog] : [])))
  return dialogs.filter((dialog) => opened.has(dialog.name)).flatMap((dialog) => treeProblems(dialog.tree, [...sent, ...sentByBlocks(dialog.tree, picksOf)]))
}
