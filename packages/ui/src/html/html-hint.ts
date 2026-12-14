import type { FieldModel, FieldViewModel } from '@protobase/schema'

/** Whether the view shows a field as HTML (`.html()`), which only a text field takes. */
export const isHtml = (field: FieldModel, hints: FieldViewModel | undefined) => field.type === 'text' && Boolean(hints?.html)
