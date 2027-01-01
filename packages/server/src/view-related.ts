import { resolveFieldPath } from '@protobase/layout'
import { checkFilter, checkOrderBy, parseFilter, parseOrderBy, type FilterExpr, type RelatedModel, type RelatedPresentation, type ResourceModel, type ViewModel } from '@protobase/schema'
import { isLineField, relatedTarget, rowButtonErrors } from '@protobase/schema/internal'
import { relatedCardErrors } from './view-related-cards'

/** What is wrong with a filter of `model`; `@user.<name>` passes where a reader fills it, as a list read's does, unless `readerless`. */
export const filterErrors = (model: ResourceModel, source: string | undefined, { readerless = false } = {}) => {
  if (source === undefined) return []
  const parsed = parseFilter(source)
  if (!parsed.ok) return parsed.errors.map((error) => error.message)
  const checked = parsed.ast ? checkFilter(model, parsed.ast, readerless ? {} : { reader: 'sample' }) : undefined
  return checked && !checked.ok ? checked.errors.map((error) => error.message) : []
}

export const sortErrors = (model: ResourceModel, source: string | undefined) => {
  if (source === undefined) return []
  const parsed = parseOrderBy(source)
  if (!parsed.ok) return parsed.errors.map((error) => error.message)
  const checked = checkOrderBy(model, parsed.items)
  return checked.ok ? [] : checked.errors.map((error) => error.message)
}

// The app filters on the field, so it must be filterable; `to` names the resource it must point at.
export const matchErrors = (model: ResourceModel, name: string, to?: string) => {
  const field = Object.hasOwn(model.fields, name) ? model.fields[name]! : undefined
  if (!field) return [`unknown field "${name}" on ${model.name}`]
  if (!field.filterable) return [`"${name}" on ${model.name} is not filterable`]
  if (to !== undefined && field.relation?.resource !== to) return [`"${name}" on ${model.name} is not a relation to ${to}`]
  return []
}

const keyText = (via: ResourceModel, name: string) => Object.hasOwn(via.fields, name) && via.fields[name]!.type === 'text'

// Whether every record the filter takes has `name` in `field`: as the filter's one comparison, or one all must meet
const requires = (node: FilterExpr, field: string, name: string): boolean => {
  if (node.kind === 'and') return node.args.some((each) => requires(each, field, name))
  return node.kind === 'compare' && node.op === '=' && node.field.path.join('.') === field && node.value.kind === 'string' && node.value.value === name
}

// A join whose records point at any resource holds the key as text, which two resources may share
const textErrors = (via: ResourceModel, { field, resourceField, filter }: NonNullable<RelatedModel['through']>, resource: string) => {
  const errors = matchErrors(via, field)
  if (resourceField === undefined) return [...errors, `"${field}" on ${via.name} holds the key of any resource as text, so name the field that says of which one with resourceField`]
  const parsed = parseFilter(filter ?? '')
  // One that does not parse is reported as such
  if (errors.length > 0 || !parsed.ok || (parsed.ast && requires(parsed.ast, resourceField, resource))) return errors
  return [`"${field}" on ${via.name} holds the key of any resource as text, so it needs the filter ${resourceField} = "${resource}"`]
}

/** The field whose values the `through` records hand on: `key`, else their single-column primary key. */
export const throughKey = (via: ResourceModel, key: string | undefined) => key ?? (via.primaryKey.length === 1 ? via.primaryKey[0] : undefined)

const throughErrors = (through: NonNullable<RelatedModel['through']>, resource: string, models: Record<string, ResourceModel>) => {
  const via = models[through.resource]
  if (!via) return [`unknown resource "${through.resource}"`]
  const key = throughKey(via, through.key)
  return [
    ...(keyText(via, through.field) ? textErrors(via, through, resource) : matchErrors(via, through.field, resource)),
    ...(key === undefined ? [`${via.name} has a composite key, so name the field to collect with "key"`] : Object.hasOwn(via.fields, key) ? [] : [`unknown field "${key}" on ${via.name}`]),
    ...filterErrors(via, through.filter).map((error) => `filter: ${error}`),
  ].map((error) => `through: ${error}`)
}

// A section reads through its join resource with `related()`, so the key must be filterable and meet the listed field.
const sectionThroughErrors = (item: RelatedModel, models: Record<string, ResourceModel>) => {
  const via = item.through && models[item.through.resource]
  const key = via && throughKey(via, item.through!.key)
  const target = models[item.resource]
  const listed = target && Object.hasOwn(target.fields, item.field) ? target.fields[item.field] : undefined
  const held = via && key !== undefined && Object.hasOwn(via.fields, key) ? via.fields[key] : undefined
  if (!via || !held || !target || !listed) return []
  if (!held.filterable) return [`through: "${held.name}" on ${via.name} is not filterable`]
  const meets = relatedTarget(via, held) !== undefined && relatedTarget(via, held) === relatedTarget(target, listed)
  return meets ? [] : [`through: "${held.name}" on ${via.name} and "${item.field}" on ${target.name} do not point at one resource`]
}

/** What is wrong with the relation a related section's rows open; empty without one. */
export const openErrors = (item: RelatedModel, models: Record<string, ResourceModel>): string[] => {
  const target = models[item.resource]
  if (item.open === undefined || !target) return []
  const field = Object.hasOwn(target.fields, item.open) ? target.fields[item.open]! : undefined
  if (!field) return [`open: unknown field "${item.open}" on ${target.name}`]
  if (field.type !== 'relation' || !field.relation) return [`open: "${item.open}" on ${target.name} is not a relation`]
  if (item.open === item.field) return [`open: "${item.open}" is the field that matches this record`]
  const far = models[field.relation.resource]
  if (!far) return [`open: unknown resource "${field.relation.resource}"`]
  return far.primaryKey.length === 1 ? [] : [`open: ${far.name} has a composite key, so its records cannot be opened from "${item.open}"`]
}

/** What is wrong with matching `field` of the listed records against the `from` field of the owner's record. */
const fromErrors = (item: RelatedModel, from: string, owner: ResourceModel, target: ResourceModel) => {
  if (item.through) return ['from and through cannot be combined']
  const source = Object.hasOwn(owner.fields, from) ? owner.fields[from]! : undefined
  if (!source) return [`from: unknown field "${from}" on ${owner.name}`]
  if (source.sensitive) return [`from: "${from}" on ${owner.name} is sensitive`]
  const match = Object.hasOwn(target.fields, item.field) ? target.fields[item.field]! : undefined
  if (!match) return []
  const sameKind = source.type === match.type && source.relation?.resource === match.relation?.resource
  return sameKind ? [] : [`from: "${from}" on ${owner.name} and "${item.field}" on ${target.name} do not hold the same kind of value`]
}

// The options that page or open the listed records, which a section showing its one record has no use for
const listOnly = ['limit', 'display'] as const

const presentations: readonly string[] = ['cards', 'compact', 'record'] satisfies RelatedPresentation[]

/** What is wrong with how a related section presents its records: cards, its one record, or the list's table or display. */
const presentationErrors = (item: RelatedModel) => [
  ...(item.presentation === undefined || presentations.includes(item.presentation) ? [] : [`presentation must be "cards", "compact" or "record", not "${String(item.presentation)}"`]),
  ...(item.actions === undefined || item.presentation === 'cards' || item.presentation === 'compact' ? [] : ['actions need presentation "cards" or "compact"']),
  ...(item.presentation === 'record' ? listOnly.filter((key) => item[key] !== undefined).map((key) => `presentation "record" shows one record, so it takes no ${key}`) : []),
]

// The options of a related section that the record's lines keep; the others pick, page or present records, while the lines show them all.
const linesOptions = new Set(['kind', 'title', 'help', 'resource', 'field', 'when', 'lines'])

const detailErrors = (details: readonly string[], link: string, target: ResourceModel) =>
  details.flatMap((name, index) => {
    if (!Object.hasOwn(target.fields, name)) return [`lines: details: "${name}" is no field of ${target.name}`]
    if (details.indexOf(name) !== index) return [`lines: details: "${name}" is named twice`]
    return isLineField(target, link, name) ? [] : [`lines: details: "${name}" is write-only or filled in by the lines themselves, so nobody edits it there`]
  })

/** What is wrong with a related section that holds the record's lines: all records ordered `within` the record by `field`. */
const linesErrors = (item: RelatedModel, target: ResourceModel) => {
  if (!item.lines) return []
  const extra = Object.keys(item).filter((key) => !linesOptions.has(key))
  return [
    ...extra.map((key) => `lines cannot be combined with "${key}"`),
    ...(item.lines === true ? [] : detailErrors(item.lines.details, item.field, target)),
    ...(target.position?.within === item.field ? [] : [`lines need ${target.name} ordered within "${item.field}", with .position(..., { within })`]),
  ]
}

/**
 * What is wrong with a related section on the record page of `resource`, against these models; empty when it can be
 * shown. Against the full models it checks the config; against a caller's models, whether that caller can use it.
 */
export const relatedErrors = (item: RelatedModel, resource: string, models: Record<string, ResourceModel>): string[] => {
  const owner = models[resource]
  const target = models[item.resource]
  if (!owner || !target) return [`unknown resource "${owner ? item.resource : resource}"`]
  if (owner.primaryKey.length !== 1) return [`${resource} has a composite key, so a related section cannot match it`]
  return [
    ...(item.from !== undefined
      ? [...matchErrors(target, item.field), ...fromErrors(item, item.from, owner, target)]
      : item.through
        ? [...throughErrors(item.through, resource, models), ...matchErrors(target, item.field)]
        : matchErrors(target, item.field, resource)),
    ...filterErrors(target, item.filter).map((error) => `filter: ${error}`),
    ...sortErrors(target, item.sort).map((error) => `sort: ${error}`),
    ...(item.columns ?? []).flatMap((column) => {
      const resolved = resolveFieldPath(models, target.name, column)
      if (!resolved.ok) return [`column: ${resolved.message}`]
      return resolved.steps.at(-1)!.field.sensitive ? [`column: "${column}" is sensitive, so it cannot be listed`] : []
    }),
    ...(item.limit === undefined || (Number.isInteger(item.limit) && item.limit >= 1 && item.limit <= 100) ? [] : ['limit must be a whole number from 1 to 100']),
    ...openErrors(item, models),
    ...presentationErrors(item),
    ...relatedCardErrors(item, target),
    ...linesErrors(item, target),
  ]
}

/** What is wrong with a related section, beyond what it shares with a related column: see `relatedErrors`. */
export const relatedSectionErrors = (item: RelatedModel, resource: string, models: Record<string, ResourceModel>) => [...relatedErrors(item, resource, models), ...sectionThroughErrors(item, models)]

/** The `actions` of a related section, or of a conversation's cards, that are no named action of any of its resource's views, such as one role's own, among `views`. */
export const relatedActionErrors = (item: Pick<RelatedModel, 'resource' | 'actions'>, views: readonly ViewModel[]) => {
  const named = new Set(views.filter((view) => view.resource === item.resource).flatMap((view) => view.actions.map((action) => action.name)))
  return (item.actions ?? []).flatMap((name) => (named.has(name) ? [] : [`actions: "${name}" is no named action of the ${item.resource} view`]))
}

/**
 * What is wrong with a related section's `button`, against these models and the app's `pages`: see `rowButtonErrors`.
 * It is checked apart from the section, so a caller who cannot follow it still gets the section, without the button.
 */
export const relatedButtonErrors = (item: RelatedModel, models: Record<string, ResourceModel>, pages?: ReadonlySet<string>, createPages?: ReadonlySet<string>) => {
  const target = models[item.resource]
  if (item.button === undefined || !target) return []
  if (item.lines) return ['button: the lines are edited in place, so they take no button']
  return rowButtonErrors(item.button, target, { models, pages, createPages }).map((error) => `button: ${error}`)
}
