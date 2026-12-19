import type { ResourceModel } from '@protobase/schema'
import { recordKey } from '../../live/model-helpers'
import { viewedFile, type SiblingFile, type ViewedFile } from './file-viewer'

// The relation fields a list can filter by, which the record points at a record with; the tenant is the same anyway.
const sharedRelations = (model: ResourceModel, record: Record<string, unknown>) =>
  Object.values(model.fields).filter((field) => field.type === 'relation' && field.filterable && field.name !== model.tenant && record[field.name] != null)

// A relation's value as a list row holds it, `{ id, name }` when labelled, or as it is.
const relationValue = (value: unknown) => (typeof value === 'object' && value !== null && 'id' in value ? (value as { id: unknown }).id : value)

// The terms each step of siblings is read by, nearest first, each ANDed: the record's value of each declared relation
// in turn, or of every relation a list filters by at once. A relation the caller cannot read, or the record leaves
// empty, is no step.
const siblingSteps = (model: ResourceModel, record: Record<string, unknown>, declared: readonly string[] | undefined) => {
  const term = (name: string) => ({ field: name, value: relationValue(record[name]) })
  if (!declared) {
    const shared = sharedRelations(model, record)
    return shared.length === 0 ? [] : [shared.map((field) => term(field.name))]
  }
  return declared.filter((name) => Object.hasOwn(model.fields, name) && record[name] != null).map((name) => [term(name)])
}

type Step = ReturnType<typeof siblingSteps>[number]

/** The relation fields the sibling records are read by, which a read of them must hold to put them nearest first. */
export const siblingStepFields = (model: ResourceModel, record: Record<string, unknown>, declared?: readonly string[]) => [
  ...new Set(siblingSteps(model, record, declared).flatMap((step) => step.map(({ field }) => field))),
]

const stepText = (step: Step) => step.map(({ field, value }) => `${field} = ${JSON.stringify(value)}`).join(' AND ')

/**
 * The filter for the records of `model` whose files are `record`'s siblings: those that point at every record it points
 * at, through the relations a list can filter by, or with `declared`, the field hint's `siblings`, those that share its
 * value of any of them; `undefined` when there are none, so that it has no siblings outside itself.
 */
export const siblingFilter = (model: ResourceModel, record: Record<string, unknown>, declared?: readonly string[]) => {
  const steps = siblingSteps(model, record, declared)
  if (steps.length === 0) return
  return steps.length === 1 ? stepText(steps[0]!) : steps.map((step) => `(${stepText(step)})`).join(' OR ')
}

/**
 * `record` and the sibling records read by `siblingFilter`, nearest first: `record` itself, then those of the first
 * step they share, in the order they were read.
 */
export const nearestFirst = (model: ResourceModel, record: Record<string, unknown>, rows: readonly Record<string, unknown>[], declared?: readonly string[]) => {
  const steps = siblingSteps(model, record, declared)
  const stepOf = (row: Record<string, unknown>) => steps.findIndex((step) => step.every(({ field, value }) => relationValue(row[field]) === value))
  const ranked = rows.map((row, index) => ({ row, index, step: stepOf(row) })).filter(({ step }) => step >= 0)
  return [record, ...ranked.sort((a, b) => a.step - b.step || a.index - b.index).map(({ row }) => row)]
}

/**
 * The files of `records`, every file field of each, but `file` itself, each once by its stored `uri`, with the key of
 * its record and its field.
 */
export const siblingFiles = (model: ResourceModel, records: readonly Record<string, unknown>[], file: ViewedFile) => {
  const fileFields = Object.values(model.fields).filter((field) => field.type === 'file')
  const found = new Map<string, SiblingFile>()
  for (const record of records) {
    for (const field of fileFields) {
      const sibling = viewedFile(record[field.name])
      if (sibling && sibling.uri !== file.uri && !found.has(sibling.uri)) found.set(sibling.uri, { ...sibling, key: recordKey(model, record), field: field.name })
    }
  }
  return [...found.values()]
}
