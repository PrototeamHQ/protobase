import type { FieldModel, FieldType, FormTemplateModel, ResourceModel } from '@protobase/schema'
import type { Entry } from '../registry'
import { requiredOnCreate } from '../validate-body'

// The fields a form has an editor for, without a list to pick from or an upload: a visitor can read nothing and upload
// nothing.
const plainTypes: readonly FieldType[] = ['text', 'integer', 'bigint', 'decimal', 'boolean', 'date', 'enum', 'currency', 'country']

const unfillable = (model: ResourceModel, name: string, field: FieldModel | undefined) => {
  if (!field) return `field "${name}" does not exist on ${model.name}`
  if (field.readOnly) return `field "${name}" is read-only, so nobody fills it in`
  if (field.sensitive && !field.encrypted) return `field "${name}" is sensitive, and a public form takes only encrypted ones of them`
  if (field.type === 'relation') return `field "${name}" is a relation, whose records a visitor cannot read to pick one`
  if (field.type === 'file') return `field "${name}" is a file field, and a visitor cannot upload`
  if (!plainTypes.includes(field.type)) return `field "${name}" is ${field.type}, which a form has no input for`
  if (name === model.tenant) return `field "${name}" is the tenant, which the server sets`
  return undefined
}

/**
 * The fields a template without a layout asks for: those its target names, or every field the anonymous role may create
 * that a visitor can fill in, but those it omits; every such field for a role that creates nothing yet, to name in its grant.
 */
export const targetFields = (model: ResourceModel, { fields, omit = [] }: FormTemplateModel['target'], granted: readonly string[] | undefined) =>
  fields ?? Object.values(model.fields).filter((field) => (!granted || granted.includes(field.name)) && !omit.includes(field.name) && unfillable(model, field.name, field) === undefined).map((field) => field.name)

/** What keeps a visitor from filling in `fields`, and the fields every create must give that they leave out. */
export const formFieldProblems = ({ model, source }: Entry, { omit = [] }: FormTemplateModel['target'], fields: readonly string[], granted: readonly string[]) => {
  const asked = fields.flatMap((name) => unfillable(model, name, model.fields[name]) ?? (granted.includes(name) ? [] : [`the anonymous role does not create "${name}": add it to { '${model.name}.create': [...] }`]))
  const unknown = omit.filter((name) => !model.fields[name]).map((name) => `it omits "${name}", which does not exist on ${model.name}`)
  const sources = source.state.fields ?? {}
  const missing = Object.values(model.fields)
    .filter((field) => !field.readOnly && field.name !== model.tenant && !fields.includes(field.name))
    .filter((field) => sources[field.name] && requiredOnCreate(field, sources[field.name]!.schema))
    .map((field) => `it leaves out "${field.name}", which every create must give, so no submission could be saved`)
  return [...(fields.length === 0 ? ['it asks for no fields'] : []), ...asked, ...unknown, ...missing]
}
