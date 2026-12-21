import type { BlockElementModel, ListDisplayModel, ListModel, ViewModel } from '@protobase/schema'

/**
 * A frame a view puts in a slot of its own: a list display's, its own list's or a named one's, which draws the list's
 * rows outside any record, or a field's editor or file viewer, which draws in the field's record. `root` is that
 * record's resource, none for a list's.
 */
export type FrameSlot = { element: BlockElementModel; needs: string; where: string; field?: string; root?: string }

const listFrames = (list: ListModel | undefined, named?: string): FrameSlot[] =>
  (list?.displays ?? []).flatMap((display) => (display.kind === 'frame' ? [{ element: display.frame, needs: 'list', where: `${named === undefined ? '' : `list "${named}" `}display "${display.name}"` }] : []))

/** The frames of a view's slots: its lists' displays and its fields' editors and file viewers. */
export const frameSlots = (view: ViewModel): FrameSlot[] => [
  ...listFrames(view.list),
  ...(view.lists ?? []).flatMap((named) => listFrames(named.list, named.name)),
  ...Object.entries(view.fields).flatMap(([name, hints]) => {
    if (!hints.frame) return []
    const declared = (hints.frame.frame as { needs?: string } | undefined)?.needs
    return [{ element: hints.frame, needs: declared === 'file' ? 'file' : 'form', where: `field "${name}" frame`, field: name, root: view.resource }]
  }),
]

const mapListFrames = (list: ListModel, map: (element: BlockElementModel) => BlockElementModel): ListModel =>
  list.displays ? { ...list, displays: list.displays.map((display): ListDisplayModel => (display.kind === 'frame' ? { ...display, frame: map(display.frame) } : display)) } : list

/** The view with each frame of its slots given by `map`, which gets the record's resource it draws in, none for a list's. */
export const mapFrameSlots = (view: ViewModel, map: (element: BlockElementModel, root?: string) => BlockElementModel): ViewModel => ({
  ...view,
  ...(view.list && { list: mapListFrames(view.list, (element) => map(element)) }),
  ...(view.lists && { lists: view.lists.map((named) => (named.list ? { ...named, list: mapListFrames(named.list, (element) => map(element)) } : named)) }),
  fields: Object.fromEntries(Object.entries(view.fields).map(([name, hints]) => [name, hints.frame ? { ...hints, frame: map(hints.frame, view.resource) } : hints])),
})
