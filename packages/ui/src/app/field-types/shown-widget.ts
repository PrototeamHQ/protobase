import { isFrameNode, type LayoutNode } from '@protobase/layout'
import type { FieldModel, FieldViewModel, JsonValue } from '@protobase/schema'
import { frameFieldWidget } from './frame-widget'
import { useProjectUi } from '../pages/project-ui'
import { builtInFields } from './built-in-fields'
import type { FieldWidget } from './field-widget'

/**
 * The field type a field shows with: its registered name, its components and the view's props for it; `frame` when a
 * frame element edits it, which only its editor draws.
 */
export type ShownWidget = { name: string; widget: FieldWidget; props: Record<string, JsonValue>; frame?: true }

// The field type of that name: one of `fields`, else a built-in one
const named = (fields: Readonly<Record<string, FieldWidget>> | undefined, name: string) => {
  if (fields && Object.hasOwn(fields, name)) return fields[name]
  if (Object.hasOwn(builtInFields, name)) return builtInFields[name]
  return
}

/**
 * The field type the view's `hints` choose for `field`, when one of `fields` or a built-in one (`builtInFields`) has
 * that name and shows the field's storage type; otherwise undefined, and the field shows as it would without one. A
 * sensitive field never comes with its value, so it keeps its own.
 */
export const shownWidget = (fields: Readonly<Record<string, FieldWidget>> | undefined, field: FieldModel, hints: FieldViewModel | undefined): ShownWidget | undefined => {
  const chosen = hints?.widget
  if (!chosen || field.sensitive) return undefined
  const widget = named(fields, chosen.name)
  return widget?.of.includes(field.type) ? { name: chosen.name, widget, props: chosen.props ?? {} } : undefined
}

/** `shownWidget` with the field types of the project's UI and its plugins. */
export const useShownWidget = (field: FieldModel, hints: FieldViewModel | undefined) => shownWidget(useProjectUi().fields, field, hints)

// The frame element that edits a field on forms, which the view's hints give it
const editorFrame = (field: FieldModel, hints: FieldViewModel | undefined) => {
  const frame = hints?.frame as LayoutNode | undefined
  return !field.sensitive && frame && isFrameNode(frame) && frame.frame.needs === 'form' ? frame : undefined
}

/** What edits a field on forms: the frame element the view gives it, else its field type as `useShownWidget` finds it. */
export const useShownEditor = (field: FieldModel, hints: FieldViewModel | undefined): ShownWidget | undefined => {
  const shown = useShownWidget(field, hints)
  const frame = editorFrame(field, hints)
  return frame ? { name: frame.type, widget: frameFieldWidget(frame), props: {}, frame: true } : shown
}

/**
 * Whether a field takes the whole row of a form: a field a frame edits, a text of several lines, markdown, HTML, a field type that says so, or JSON
 * without one, which shows written out on several lines.
 */
export const isWideField = (fields: Readonly<Record<string, FieldWidget>> | undefined, field: FieldModel, hints: FieldViewModel | undefined) => {
  const shown = shownWidget(fields, field, hints)
  return Boolean(editorFrame(field, hints) || hints?.multiline || hints?.markdown || hints?.html || (shown ? shown.widget.wide : field.type === 'json'))
}
