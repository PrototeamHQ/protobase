import { isRecordCondition, type FieldModel, type FieldViewModel, type RecordWhen, type ResourceModel, type ViewModel } from '@protobase/schema'
import { layoutItems } from '@protobase/schema/internal'

// Which fields a new record's form asks for, and in which sections: the view's sections narrowed to what a create can
// set, and a last section for the rest. The server builds the default create page from it, and a create form in place
// draws its fields by it.

/** A section of the create form: its title and help, and its fields by name. */
export type CreateSection = { title: string; help?: string; fields: string[] }

/** The titles of the sections the view's layout does not give, for the fields it leaves out. */
export type CreateSectionTitles = { details: string; otherFields: string }

const shownOnly = new Set(['uuid', 'timestamp', 'relation'])

/**
 * Whether a form edits the field: not read-only, nor of a type it shows only. JSON is edited only by the field type the
 * view's `hints` choose for it (`.widget(name)`), as there is no built-in input for it.
 */
export const isEditable = (field: FieldModel, hints?: FieldViewModel) => {
  if (field.readOnly || shownOnly.has(field.type)) return false
  return field.type !== 'json' || hints?.widget !== undefined
}

/**
 * Fields the user can set on a new record: not read-only, not the tenant, no JSON but through a field type
 * (`isEditable`), and none the view leaves off the create form (`notOnCreate`).
 */
export const isCreatable = (model: ResourceModel, field: FieldModel, hints?: FieldViewModel) =>
  field.name !== model.tenant && !field.readOnly && !hints?.notOnCreate && (field.type === 'relation' || isEditable(field, hints))

// A form shows what is meant for it and for always; a record condition is decided on a record, so a form has none
const onForm = (when: RecordWhen | undefined) => when !== 'reading'

/**
 * The view's sections limited to creatable fields, plus a section for any creatable field the layout leaves out. The
 * create form is a form, so sections and fields meant only for reading the record stay out of their sections, and a
 * creatable field among them lands in that last section. A write-only field is on the form only where a section names it.
 */
export const createSections = (model: ResourceModel, view: ViewModel | undefined, titles: CreateSectionTitles): CreateSection[] => {
  const creatable = Object.values(model.fields).filter((field) => isCreatable(model, field, view?.fields[field.name])).map((field) => field.name)
  const placed = new Set<string>()
  const sections = layoutItems(view?.layout ?? []).flatMap((item) => {
    if (item.kind !== 'section' || isRecordCondition(item.when) || !onForm(item.when)) return []
    const fields = item.fields.filter((name) => creatable.includes(name) && !placed.has(name) && onForm(view?.fields[name]?.when))
    fields.forEach((name) => placed.add(name))
    return fields.length > 0 ? [{ title: item.title, ...(item.help !== undefined && { help: item.help }), fields }] : []
  })
  const rest = creatable.filter((name) => !placed.has(name) && !model.fields[name]!.writeOnly)
  if (rest.length === 0) return sections
  if (view?.defaultLayout) return [{ title: titles.details, fields: rest }, ...sections]
  return [...sections, { title: sections.length === 0 ? titles.details : titles.otherFields, fields: rest }]
}
