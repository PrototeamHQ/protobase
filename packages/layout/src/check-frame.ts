import type { ResourceModel } from '@protobase/schema'
import { frameReadProblems } from './frame-read-problems'
import type { FrameSpec } from './frame-spec'
import type { LayoutNode } from './node'
import { innermost, type Scope } from './walk'

export type FrameCheckInput = {
  models: Record<string, ResourceModel>
  /** The named actions of a resource, from all of its views. */
  actions: (resource: string) => ReadonlySet<string>
  /** The app's API functions; tickets go unchecked without them. */
  functions?: ReadonlySet<string>
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

/** The resources a frame's actions may run on: the record around it, or that its slot gives it, and its reads' rows. */
const targetResources = (node: LayoutNode & { frame: FrameSpec }, around: string | undefined) => [
  ...(around === undefined ? [] : [around]),
  ...(node.frame.reads ?? []).flatMap((name) => text(node.props[name]) ?? []),
]

/**
 * What a frame element names that the app does not have: an action no resource it can run on has, a ticket or
 * socket function the app does not have, or a resource whose changes it hears that is not live. `around` is the resource of the record or list its slot gives it.
 */
export const frameSpecProblems = (node: LayoutNode & { frame: FrameSpec }, around: string | undefined, { models, actions, functions }: FrameCheckInput): string[] => {
  const targets = targetResources(node, around).filter((resource) => models[resource])
  const unknownActions = (node.frame.actions ?? []).filter((name) => !targets.some((resource) => actions(resource).has(name)))
  const unknownTickets = functions ? (node.frame.tickets ?? []).filter((name) => !functions.has(name)) : []
  const unknownSockets = functions ? (node.frame.sockets ?? []).filter((name) => !functions.has(name)) : []
  const unheard = (node.frame.changes ?? []).filter((name) => !models[name]?.live)
  return [
    ...unknownActions.map((name) => `frame action "${name}" is no action of ${targets.length > 0 ? targets.join(' or ') : 'a record it can act on: it has no record around it and no reads'}`),
    ...unknownTickets.map((name) => `frame ticket "${name}" is no API function of the app`),
    ...unknownSockets.map((name) => `frame socket "${name}" is no API function of the app`),
    ...unheard.map((name) => `frame changes "${name}" is no live resource of the app: only a .live() resource's changes reach the page`),
  ]
}

/**
 * The problems of a frame element in a tree: only a frame of the page or of the record around it draws there, the
 * latter inside a record; the others go in their own slots (a list display, a field's editor, a file viewer). Each of
 * its reads must be one the API would make (`frameReadProblems`).
 */
export const frameTreeProblems = (node: LayoutNode & { frame: FrameSpec }, scope: Scope, input: FrameCheckInput): string[] => {
  const { needs } = node.frame
  if (needs !== 'page' && needs !== 'record') return [`<${node.type}> is a frame of a ${needs}, which draws in its own slot, not in a tree`]
  const record = innermost(scope)?.resource ?? scope.root
  if (needs === 'record' && record === undefined) return [`<${node.type}> is a frame of a record, so it needs a record around it`]
  return [...frameReadProblems(node, input.models), ...frameSpecProblems(node, needs === 'record' ? record : undefined, input)]
}
