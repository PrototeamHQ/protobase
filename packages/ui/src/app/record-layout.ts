import type { LayoutItemModel, ResourceModel, ViewModel } from '@protobase/schema'
import { text } from './record-messages'

const hidden = (model: ResourceModel, name: string) => name === model.tenant || model.primaryKey.includes(name)

/**
 * The view's layout, or one section with the editable fields when the view has none, then History when the resource
 * keeps it and Comments when it takes them. The read view, which is all a user who may only read the resource gets,
 * shows every field: the record rather than what can be changed.
 */
export const layoutFor = (model: ResourceModel, view: ViewModel | undefined, read: boolean): LayoutItemModel[] => {
  if (view && view.layout.length > 0) return view.layout
  // A write-only field is edited only where the view's layout names it
  const shown = Object.values(model.fields).filter((field) => !hidden(model, field.name) && !field.writeOnly)
  const editable = shown.filter((field) => !field.readOnly)
  const fields = (editable.length > 0 && !read ? editable : shown).map((field) => field.name)
  return [{ kind: 'section', title: text('details'), fields }, ...(model.history ? [{ kind: 'history' as const, title: text('history') }] : []), ...(model.comments ? [{ kind: 'comments' as const, title: text('comments') }] : [])]
}
