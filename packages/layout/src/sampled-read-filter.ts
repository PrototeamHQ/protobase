import { checkFilter, checkOrderBy, parseFilter, parseOrderBy, type FieldPath, type FilterExpr, type RelatedFilter, type ResourceModel } from '@protobase/schema'
import { relatedErrors, relatedTarget, splitRelated } from '@protobase/schema/internal'
import { sampleSlots } from './filter-slots'

// A list-style read's filter, checked before anyone reads it as the API checks it then: each `related()` term ANDed at
// the top, of the filter or of a term's subfilter, reads another resource the models hold, and the rest checks as any
// filter does. A slot's stand-in that does not fit its field's type is no error: the page fills the real value.

type Models = Readonly<Record<string, ResourceModel>>

const presentField = (model: ResourceModel, field: FieldPath) => {
  const checked = checkFilter(model, { kind: 'present', field, span: field.span })
  return checked.ok && checked.filter.kind === 'present' ? checked.filter.field : undefined
}

const fieldName = (field: FieldPath) => field.path.join('.')

const orderErrors = (model: ResourceModel, source: string | undefined): string[] => {
  if (source === undefined || source.trim() === '') return []
  const parsed = parseOrderBy(source)
  if (!parsed.ok) return parsed.errors.map((error) => error.message)
  const checked = checkOrderBy(model, parsed.items)
  return checked.ok ? [] : checked.errors.map((error) => error.message)
}

// What keeps a term from reading: what it names, whether its two fields hold keys of one resource, and its page
const termErrors = (models: Models, model: ResourceModel, term: RelatedFilter, atSlot: ReadonlySet<number>): string[] => {
  const at = `related(${fieldName(term.field)}, ${term.resource}.${term.key})`
  const target = models[term.resource]
  if (!target) return [`${at}: unknown resource "${term.resource}"`]
  const field = presentField(model, term.field)
  if (!field) return [`${at}: "${fieldName(term.field)}" is no filterable field of ${model.name}`]
  const key = Object.hasOwn(target.fields, term.key) ? presentField(target, { kind: 'field', path: [term.key], span: term.span }) : undefined
  if (!key) return [`${at}: "${term.key}" is no filterable field of ${target.name}`]
  // A JSON list of keys holds keys of the resource `field` points at
  const pointsAt = relatedTarget(model, field)
  const meets = pointsAt !== undefined && (key.type === 'json' ? models[pointsAt] !== undefined : pointsAt === relatedTarget(target, key))
  if (!meets) return [`${at}: ${model.name}.${fieldName(term.field)} and ${target.name}.${term.key} hold no keys of one resource`]
  const page = term.pageToken !== undefined && term.limit === undefined ? [`${at}: a page token needs the limit it was read with`] : []
  return [...page, ...orderErrors(target, term.orderBy).map((error) => `${at} order: ${error}`), ...astErrors(models, target, term.filter, atSlot).map((error) => `${at}: ${error}`)]
}

const astErrors = (models: Models, model: ResourceModel, ast: FilterExpr | undefined, atSlot: ReadonlySet<number>): string[] => {
  if (!ast) return []
  const { terms, rest } = splitRelated(ast)
  const checked = rest && checkFilter(model, rest, { reader: 'sample' })
  const own = checked && !checked.ok ? checked.errors.filter((error) => !(error.code === 'invalid-value' && atSlot.has(error.span.start))).map((error) => error.message) : []
  return [...own, ...terms.flatMap((term) => termErrors(models, model, term, atSlot))]
}

const readErrors = (models: Models, model: ResourceModel, text: string, atSlot: ReadonlySet<number>): string[] => {
  const parsed = parseFilter(text)
  if (!parsed.ok) return parsed.errors.map((error) => error.message)
  if (!parsed.ast) return []
  const shape = relatedErrors(parsed.ast)
  if (shape.length > 0) return shape.map((error) => error.message)
  return astErrors(models, model, parsed.ast, atSlot)
}

/**
 * The messages of what is wrong with a view's own list filter on `model`, which the API reads as it is written: its
 * `related()` terms read `models`' records, and `@user.<name>` stands in for a value.
 */
export const readFilterErrors = (models: Models, model: ResourceModel, source: string): string[] => readErrors(models, model, source, new Set())

/**
 * The messages of what is wrong with a list-style read's filter on `model`, its `{{path}}` slots and `@user.<name>`
 * standing in for values: as `sampledFilterErrors`, but a `related()` term ANDed with the rest reads `models`' records.
 */
export const sampledReadFilterErrors = (models: Models, model: ResourceModel, source: string): string[] => {
  const { text, slots } = sampleSlots(source)
  return readErrors(models, model, text, new Set(slots.map((slot) => slot.start)))
}
