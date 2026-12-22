import type { LayoutNode } from '@protobase/layout'
import { useFrameSlots } from '../frames/frame-slots'
import type { FieldWidget, FieldWidgetEditorProps } from './field-widget'

const FrameEditor = ({ node, field, value, onChange, invalid }: FieldWidgetEditorProps & { node: LayoutNode }) => {
  const Editor = useFrameSlots()?.fieldEditor
  return Editor ? <Editor node={node} field={field} value={value} onChange={onChange} invalid={invalid} /> : null
}

const widgets = new WeakMap<LayoutNode, FieldWidget>()

/**
 * The field type of a field a frame element edits: the frame on forms, and elsewhere the field as it shows without
 * one, so it takes no `display`, `cell` or `row` of its own (`WidgetPart` draws the built-in rendering for them). One
 * per element, so its editor keeps its place as the form draws again.
 */
export const frameFieldWidget = (node: LayoutNode): FieldWidget => {
  const known = widgets.get(node)
  if (known) return known
  const widget: FieldWidget = { of: [], display: () => null, editor: (props) => <FrameEditor node={node} {...props} />, wide: true }
  widgets.set(node, widget)
  return widget
}
