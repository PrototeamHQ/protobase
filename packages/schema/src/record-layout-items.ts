import { layoutItems } from './layout-items'
import type { LayoutItemModel, ResourceModel, ViewModel } from './model'

/** A record page's layout with its standard fields and sections, if used, and the caller's own language. */
export const recordLayoutItems = (model: ResourceModel, view: ViewModel | undefined, read: boolean, text: (name: 'details' | 'history' | 'comments') => string): LayoutItemModel[] => {
  const declared = view?.layout ?? []
  if (declared.length > 0 && !view?.defaultLayout) return declared
  const placed = new Set(layoutItems(declared).flatMap((item) => item.kind === 'section' ? item.fields : []))
  // The write form uses editable fields, and the read view uses every field it may show.
  const shown = Object.values(model.fields).filter((field) => field.name !== model.tenant && !model.primaryKey.includes(field.name) && !field.writeOnly && !placed.has(field.name))
  const editable = shown.filter((field) => !field.readOnly)
  const fields = (editable.length > 0 && !read ? editable : shown).map((field) => field.name)
  return [
    { kind: 'section', title: text('details'), fields },
    ...(model.history ? [{ kind: 'history' as const, title: text('history') }] : []),
    ...(model.comments ? [{ kind: 'comments' as const, title: text('comments') }] : []),
    ...declared,
  ]
}
