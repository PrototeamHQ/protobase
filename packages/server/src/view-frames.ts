import { Box, frameConflicts, frameSpecProblems, framesIn, isFrameNode, resolveFieldPath, treeFindings, type LayoutNode } from '@protobase/layout'
import { fieldRefsIn } from '@protobase/schema/internal'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { frameSlots } from './view-frame-slots'

// What a frame's fallback names that its slot does not have: it draws in the frame's place, a field's in its record
const fallbackProblems = (node: LayoutNode, root: string | undefined, input: { models: Record<string, ResourceModel>; actions: (resource: string) => ReadonlySet<string>; functions?: ReadonlySet<string> }) => {
  if (!node.fallback || node.fallback.length === 0) return []
  return treeFindings(Box({ children: node.fallback }), { ...input, ...(root !== undefined && { root }) }).problems.map((problem) => `fallback: ${problem}`)
}

// The fields a slot frame's own props reference (`fieldRef`), which are the view's resource's, as a page frame's are
// its record's
const refProblems = (node: LayoutNode, resource: string, models: Record<string, ResourceModel>) =>
  fieldRefsIn(node.props).flatMap((path) => {
    const resolved = resolveFieldPath(models, resource, path)
    return resolved.ok ? [] : [resolved.message]
  })

/**
 * What is wrong with the frames of a view's slots: an element that is no frame of what its slot gives (a list, a
 * field's value, a file field's file), one that declares reads of its own, which a slot's frame gets none of, an
 * action the view's resource does not have, a file frame on a field that holds no file, or a fallback that names what
 * its slot does not have.
 */
export const viewFrameErrors = (view: ViewModel, models: Record<string, ResourceModel>, actions: (resource: string) => ReadonlySet<string>, functions: ReadonlySet<string> | undefined): string[] =>
  frameSlots(view).flatMap(({ element, needs, where, field: name, root }) => {
    const node = element as unknown as LayoutNode
    if (!isFrameNode(node) || node.frame.needs !== needs) return [`${where}: <${element.type}> is no frame of a ${needs}`]
    if ((node.frame.reads ?? []).length > 0) return [`${where}: <${element.type}> declares reads, which a frame of a ${needs} does not get; it draws what its slot gives it`]
    const field = name === undefined ? undefined : models[view.resource]?.fields[name]
    if (needs === 'file' && field && field.type !== 'file') return [`${where}: <${element.type}> opens a file, but the field is ${field.type}`]
    const own = [...frameSpecProblems(node, view.resource, { models, actions, ...(functions && { functions }) }), ...refProblems(node, view.resource, models), ...fallbackProblems(node, root, { models, actions, ...(functions && { functions }) })]
    return own.map((problem) => `${where}: ${problem}`)
  })

/**
 * Stops startup on a frame that does not fit its slot (`viewFrameErrors`), on two frames of one name declared
 * otherwise anywhere in the config, whose one page could not be both, and, where a bundle serves with the frames it
 * built (`built`), on a frame the config uses that it has no page of, which would only ever show its fallback.
 */
export const checkFrames = (config: { views: ViewModel[]; pages: unknown; dialogs: unknown }, input: { models: Record<string, ResourceModel>; actions: (resource: string) => ReadonlySet<string>; functions?: ReadonlySet<string>; built?: ReadonlySet<string> }) => {
  const slots = config.views.flatMap((view) => {
    return input.models[view.resource] ? viewFrameErrors(view, input.models, input.actions, input.functions).map((problem) => `View "${view.resource}": ${problem}`) : []
  })
  const found = framesIn(config)
  const unbuilt = input.built ? [...new Set(found.map((frame) => frame.name))].filter((name) => !input.built!.has(name)).map((name) => `<${name}> has no page in the bundle: build it again with protobase build`) : []
  const problems = [...slots, ...frameConflicts(found), ...unbuilt]
  if (problems.length > 0) throw new Error(`The frame elements do not fit:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
