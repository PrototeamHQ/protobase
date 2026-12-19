import { frameConflicts, frameSpecProblems, framesIn, isFrameNode, type LayoutNode } from '@protobase/layout'
import type { BlockElementModel, ResourceModel, ViewModel } from '@protobase/schema'

type FrameSlot = { element: BlockElementModel; needs: string; where: string; field?: string }

// The frames a view puts in slots of their own: its list displays, and its fields' editors and file viewers
const frameSlots = (view: ViewModel): FrameSlot[] => [
  ...(view.list?.displays ?? []).flatMap((display) => (display.kind === 'frame' ? [{ element: display.frame, needs: 'list', where: `display "${display.name}"` }] : [])),
  ...Object.entries(view.fields).flatMap(([name, hints]) => {
    if (!hints.frame) return []
    const declared = (hints.frame.frame as { needs?: string } | undefined)?.needs
    return [{ element: hints.frame, needs: declared === 'file' ? 'file' : 'form', where: `field "${name}" frame`, field: name }]
  }),
]

/**
 * What is wrong with the frames of a view's slots: an element that is no frame of what its slot gives (a list, a
 * field's value, a file field's file), one that declares reads of its own, which a slot's frame gets none of, an
 * action the view's resource does not have, or a file frame on a field that holds no file.
 */
export const viewFrameErrors = (view: ViewModel, model: ResourceModel, actions: (resource: string) => ReadonlySet<string>, functions: ReadonlySet<string> | undefined): string[] =>
  frameSlots(view).flatMap(({ element, needs, where, field: name }) => {
    const node = element as unknown as LayoutNode
    if (!isFrameNode(node) || node.frame.needs !== needs) return [`${where}: <${element.type}> is no frame of a ${needs}`]
    if ((node.frame.reads ?? []).length > 0) return [`${where}: <${element.type}> declares reads, which a frame of a ${needs} does not get; it draws what its slot gives it`]
    const field = name === undefined ? undefined : model.fields[name]
    if (needs === 'file' && field && field.type !== 'file') return [`${where}: <${element.type}> opens a file, but the field is ${field.type}`]
    return frameSpecProblems(node, view.resource, { models: { [model.name]: model }, actions, ...(functions && { functions }) }).map((problem) => `${where}: ${problem}`)
  })

/**
 * Stops startup on a frame that does not fit its slot (`viewFrameErrors`) and on two frames of one name declared
 * otherwise anywhere in the config, whose one page could not be both.
 */
export const checkFrames = (config: { views: ViewModel[]; pages: unknown; dialogs: unknown }, input: { models: Record<string, ResourceModel>; actions: (resource: string) => ReadonlySet<string>; functions?: ReadonlySet<string> }) => {
  const slots = config.views.flatMap((view) => {
    const model = input.models[view.resource]
    return model ? viewFrameErrors(view, model, input.actions, input.functions).map((problem) => `View "${view.resource}": ${problem}`) : []
  })
  const problems = [...slots, ...frameConflicts(framesIn(config))]
  if (problems.length > 0) throw new Error(`The frame elements do not fit:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
