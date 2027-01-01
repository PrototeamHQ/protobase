import { buildEventModels } from './events/event-models'
import type { EventSpec } from './events/event-helpers'
import type { AnyField } from './field'
import type { FileOptions } from './files/file-options'
import type { CheckModel, FieldModel, NamedParentModel, ParentModel, PositionAfterModel, ResourceModel, SearchMatch } from './model'
import { promptFields } from './ai-prompt'
import { computedProblems } from './computed/computed-problems'
import { checksProblems } from './checks-problems'
import { openExistingProblems } from './open-existing-problems'
import { snakeCase } from './naming'
import type { FieldsInput } from './refs'
import type { BucketsModel } from './buckets/buckets-model'
import type { DerivedModel } from './derived/derived-model'
import { derivedProblems } from './derived/derived-problems'
import type { Effect } from './effects/effect-types'
import type { EffectModel } from './effects/effect-model'
import { effectProblems } from './effects/effect-problems'
import { syncModel, syncProblems } from './sync/sync-model'
import type { SyncDefinition } from './sync/sync-types'
import { lookupProblems } from './lookup/lookup-problems'
import { readerProblems } from './reader/reader-problems'
import type { ReaderCompute } from './reader/reader-types'

export type ResourceState = {
  name: string
  table?: string
  fields?: FieldsInput
  primaryKey?: string[]
  softDelete?: string
  tenant?: string
  tenantAcross?: ResourceModel['tenantAcross']
  search?: string[]
  searchMatch?: Record<string, SearchMatch>
  owner?: string
  author?: string
  position?: { field: string; within?: string; after?: PositionAfterModel }
  parents?: ParentModel[]
  parentNamedBy?: NamedParentModel
  links?: readonly [string, string]
  events?: EventSpec[]
  history?: boolean
  historyIgnore?: string[]
  comments?: boolean
  live?: boolean
  liveReads?: string[]
  liveTriggers?: false
  recordGrants?: ResourceModel['recordGrants']
  actionCapabilities?: Readonly<Record<string, string>>
  explicitGrants?: boolean
  etagFrom?: string
  openExisting?: string[]
  checks?: Record<string, CheckModel>
  buckets?: BucketsModel
  derived?: DerivedModel[]
  effects?: Effect[]
  sync?: SyncDefinition
  /** Its reader fields (`.reader()`), by name: the field each is shown as, the fields it reads and its code. */
  readers?: Record<string, { field: AnyField; reads: string[]; compute: ReaderCompute }>
}

export const parseTable = (table: string) => {
  const parts = table.split('.')
  if (parts.length === 1) return { name: parts[0]! }
  if (parts.length === 2) return { schema: parts[0]!, name: parts[1]! }
  throw new Error(`Invalid table "${table}", expected "table" or "schema.table"`)
}

// The fields an upload writes besides the file: those of `.derive()`, then the placeholder's, the type's and the size's.
const writtenFields = (file: FileOptions) => [
  ...Object.keys(file.derive ?? {}),
  ...[file.placeholder, file.typeField, file.sizeField].filter((name) => name !== undefined),
]

export const fieldModel = (name: string, field: AnyField): FieldModel => {
  const { meta } = field
  const column = meta.column ?? snakeCase(name)
  return {
    name,
    column,
    type: meta.type,
    nullable: meta.nullable,
    readOnly: meta.readOnly,
    filterable: meta.filterable,
    sortable: meta.sortable,
    aliases: [...meta.aliases],
    ...(meta.hasDefault && { default: { value: meta.defaultValue } }),
    ...(meta.dbDefault && !meta.hasDefault && { default: { db: true as const } }),
    ...(meta.sensitive && { sensitive: true as const }),
    ...(meta.encrypted && { encrypted: true as const }),
    ...(meta.strongSignIn && { strongSignIn: { minutes: meta.strongSignIn.minutes } }),
    ...(meta.enumValues && { enumValues: [...meta.enumValues] }),
    ...(meta.relation && {
      relation: { resource: meta.relation.resource, columns: meta.relation.columns ?? [column], ...(meta.relation.picks && { picks: meta.relation.picks }) },
    }),
    ...(meta.file && {
      file: {
        accept: [...meta.file.accept],
        maxSize: meta.file.maxSize,
        provider: meta.file.provider,
        ...(writtenFields(meta.file).length > 0 && { derive: writtenFields(meta.file) }),
        ...(meta.file.placeholder !== undefined && { placeholder: meta.file.placeholder }),
        ...(meta.file.typeField !== undefined && { typeField: meta.file.typeField }),
        ...(meta.file.sizeField !== undefined && { sizeField: meta.file.sizeField }),
        ...(meta.file.variants && Object.keys(meta.file.variants).length > 0 && { variants: structuredClone(meta.file.variants) }),
        ...(meta.file.original && { original: { ...meta.file.original } }),
        ...(meta.file.external && { external: true as const }),
        ...(meta.file.capture && { capture: meta.file.capture }),
        ...(meta.file.signature && { signature: true as const }),
      },
    }),
    ...(meta.ai && { ai: { prompt: meta.ai.prompt } }),
    ...(meta.rollup && { rollup: { ...meta.rollup } }),
    ...(meta.formula !== undefined && { formula: meta.formula }),
    ...(meta.lookup && { lookup: { ...meta.lookup } }),
    ...((meta.rollup || meta.formula !== undefined) && meta.precision !== undefined && { decimal: { precision: meta.precision, scale: meta.scale! } }),
  }
}

// A lookup field has no column, so it is kept apart from the fields every statement on the table reads and writes.
const fieldModels = (fields: FieldsInput, lookups: boolean) =>
  Object.fromEntries(
    Object.entries(fields)
      .filter((entry): entry is [string, AnyField] => entry[1] !== null && (entry[1].meta.lookup !== undefined) === lookups)
      .map(([key, field]) => [key, fieldModel(key, field)]),
  )

/** The model of reader field `name`: `field` as it is shown, worked out from the record's fields `reads`. */
export const readerFieldModel = (name: string, field: AnyField, reads: readonly string[]): FieldModel => ({ ...fieldModel(name, field), reader: { reads: [...reads] } })

const readerModels = (state: ResourceState) =>
  Object.fromEntries(Object.entries(state.readers ?? {}).map(([name, { field, reads }]) => [name, readerFieldModel(name, field, reads)]))

const assembleModel = (state: ResourceState): ResourceModel => {
  const { name, table, fields, primaryKey } = state
  if (!table) throw new Error(`Resource "${name}" has no table`)
  if (!fields) throw new Error(`Resource "${name}" has no fields`)
  if (!primaryKey) throw new Error(`Resource "${name}" has no primary key`)
  const own = fieldModels(fields, false)
  const lookups = fieldModels(fields, true)
  const readers = readerModels(state)
  return {
    name,
    table: parseTable(table),
    fields: own,
    ...(Object.keys(lookups).length > 0 && { lookups }),
    ...(Object.keys(readers).length > 0 && { readers }),
    primaryKey: [...primaryKey],
    ...(state.softDelete && { softDelete: state.softDelete }),
    ...(state.tenant && { tenant: state.tenant }),
    ...(state.tenant && state.tenantAcross && { tenantAcross: state.tenantAcross }),
    ...(state.search && { search: [...state.search] }),
    ...(state.searchMatch && Object.keys(state.searchMatch).length > 0 && { searchMatch: { ...state.searchMatch } }),
    ...(state.owner && { owner: state.owner }),
    ...(state.author && { author: state.author }),
    ...(state.history && { history: true as const }),
    ...(state.history && state.historyIgnore && { historyIgnore: [...state.historyIgnore] }),
    ...(state.comments && { comments: true as const }),
    ...(state.live && { live: true as const }),
    ...(state.live && state.liveReads && { liveReads: [...state.liveReads] }),
    ...(state.live && state.liveTriggers === false && { liveTriggers: false as const }),
    ...(state.recordGrants && { recordGrants: state.recordGrants }),
    ...(state.actionCapabilities && { actionCapabilities: state.actionCapabilities }),
    ...(state.explicitGrants && { explicitGrants: true as const }),
    ...(state.etagFrom && { etagFrom: state.etagFrom }),
    ...(state.position && { position: { ...state.position } }),
    ...(state.parents && { parents: state.parents.map((parent) => ({ ...parent })) }),
    ...(state.parentNamedBy && { parentNamedBy: state.parentNamedBy }),
    ...(state.links && { links: state.links }),
    ...(state.openExisting && { openExisting: [...state.openExisting] }),
    ...(state.checks && { checks: Object.fromEntries(Object.entries(state.checks).map(([name, check]) => [name, { ...check }])) }),
    ...(state.buckets && { buckets: structuredClone(state.buckets) }),
    ...(state.derived && { derived: state.derived.map((value) => ({ ...value, reads: [...value.reads] })) }),
    ...(state.sync && { sync: syncModel(state.sync, own) }),
    ...(effectsOf(state).length > 0 && { effects: effectsOf(state).map(({ effect, field }) => effectModel(effect, field)) }),
  }
}

/** The resource's effects: each field's, with its name, in the order of the fields, then the resource's own. */
export const effectsOf = (state: ResourceState) => [
  ...Object.entries(state.fields ?? {}).flatMap(([name, field]) => (field?.meta.effect ? [{ effect: field.meta.effect, field: name }] : [])),
  ...(state.effects ?? []).map((effect) => ({ effect, field: undefined })),
]

const effectModel = ({ name, on, when, maxAttempts }: Effect, field: string | undefined): EffectModel => ({
  name,
  ...(field !== undefined && { field }),
  on: [...on],
  ...(when !== undefined && { when }),
  ...(maxAttempts !== undefined && { maxAttempts }),
})

// A sensitive value must not be findable through the list API either: no filter, sort, search or key may use it.
const sensitiveProblems = (model: ResourceModel) =>
  Object.values(model.fields)
    .filter((field) => field.sensitive)
    .flatMap((field) => [
      ...(field.filterable ? ['filterable'] : []),
      ...(field.sortable ? ['sortable'] : []),
      ...(field.aliases.length > 0 ? ['aliased'] : []),
      ...(model.search?.includes(field.name) ? ['searched'] : []),
      ...([...model.primaryKey, model.tenant, model.owner, model.softDelete].includes(field.name) ? ['a key, tenant, owner or soft delete field'] : []),
    ].map((problem) => `sensitive field "${field.name}" cannot be ${problem}`))

// Only the API encrypts a value, so neither the database nor SQL may write one: no read-only field, no database default.
const encryptedProblems = (model: ResourceModel) =>
  Object.values(model.fields)
    .filter((field) => field.encrypted)
    .flatMap((field) => [
      ...(field.readOnly ? ['readOnly()'] : []),
      ...(field.default && 'db' in field.default ? ['given a database default'] : []),
    ].map((problem) => `encrypted field "${field.name}" cannot be ${problem}`))

// A file value is opaque text the server writes: never a key, a filter, a sort or a search, and its derived fields are
// read-only fields of the same resource that are no files themselves.
const fileProblems = (model: ResourceModel) =>
  Object.values(model.fields)
    .filter((field) => field.file)
    .flatMap((field) => [
      ...(field.filterable ? ['cannot be filterable'] : []),
      ...(field.sortable ? ['cannot be sortable'] : []),
      ...(field.aliases.length > 0 ? ['cannot be aliased'] : []),
      ...(field.sensitive ? ['cannot be sensitive (not implemented)'] : []),
      ...(model.search?.includes(field.name) ? ['cannot be searched'] : []),
      ...([...model.primaryKey, model.tenant, model.owner, model.softDelete].includes(field.name) ? ['cannot be a key, tenant, owner or soft delete field'] : []),
      ...(field.file!.derive ?? []).flatMap((target) => {
        const derived = Object.hasOwn(model.fields, target) ? model.fields[target]! : undefined
        if (!derived) return [`derives "${target}", which is not a field`]
        if (target === field.name || derived.file) return [`derives "${target}", which is a file field`]
        return derived.readOnly ? [] : [`derives "${target}", which must be readOnly()`]
      }),
      ...placeholderProblems(model, field),
      ...writtenTwiceProblems(field),
      ...writtenTypeProblems(model, field.file!.typeField, 'type', textField),
      ...writtenTypeProblems(model, field.file!.sizeField, 'size', integerField),
    ].map((problem) => `file field "${field.name}" ${problem}`))

// Two file fields that write one field overwrite each other's type, size or derived values.
const sharedTargetProblems = (model: ResourceModel) => {
  const writers = new Map<string, string[]>()
  for (const field of Object.values(model.fields)) {
    for (const target of new Set(field.file?.derive ?? [])) writers.set(target, [...(writers.get(target) ?? []), field.name])
  }
  return [...writers].filter(([, names]) => names.length > 1).map(([target, names]) => `file fields ${names.map((name) => `"${name}"`).join(' and ')} both write "${target}"`)
}

// Each field an upload writes is written for one reason: a `.derive()` target, the placeholder, the type or the size.
const writtenTwiceProblems = (field: FieldModel) => {
  const derive = field.file!.derive ?? []
  return [...new Set(derive.filter((target, index) => derive.indexOf(target) !== index))].map((target) => `writes "${target}" twice: as a derived field, placeholder, type or size`)
}

const textField = { types: ['text'], label: 'a text field' }
const integerField = { types: ['integer', 'bigint'], label: 'an integer or bigint field' }

// A field the upload writes a known kind of value into holds that kind; whether it exists and is read-only is checked above.
const writtenTypeProblems = (model: ResourceModel, target: string | undefined, role: string, kind: { types: string[]; label: string }) => {
  const written = target !== undefined && Object.hasOwn(model.fields, target) ? model.fields[target]! : undefined
  return written && !written.file && !kind.types.includes(written.type) ? [`has "${target}" as its ${role}, which must be ${kind.label}`] : []
}

// The placeholder's field is derived like any other (see above) and holds text.
const placeholderProblems = (model: ResourceModel, field: FieldModel) => writtenTypeProblems(model, field.file!.placeholder, 'placeholder', textField)

// The order is an integer the lists sort by; each parent's records are found by filtering on `within`.
const positionProblems = (model: ResourceModel) => {
  if (!model.position) return []
  const { field: name, within } = model.position
  const field = Object.hasOwn(model.fields, name) ? model.fields[name]! : undefined
  if (!field) return [`position "${name}" is not a field`]
  const parent = within !== undefined && Object.hasOwn(model.fields, within) ? model.fields[within]! : undefined
  if (within !== undefined && !parent) return [`position "${name}" is within "${within}", which is not a field`]
  return [
    ...(field.type !== 'integer' && field.type !== 'bigint' ? [`position "${name}" is ${field.type}, not an integer`] : []),
    ...(field.sortable ? [] : [`position "${name}" is not sortable, and the list in its order sorts by it`]),
    ...(model.primaryKey.includes(name) ? [`position "${name}" is part of the key, which a move would change`] : []),
    ...(within === name ? [`position "${name}" cannot be within itself`] : []),
    ...(parent && parent.type !== 'relation' ? [`position "${name}" is within "${within}", which is ${parent.type}, not a relation`] : []),
    ...(parent && !parent.filterable ? [`position "${name}" is within "${within}", which is not filterable, and each parent's records are found by it`] : []),
    ...(model.position.after && model.primaryKey.length !== 1 ? [`position "${name}" ranks after other records, which needs a key of one field`] : []),
  ]
}

// A parent is a relation of one column; its access is checked at runtime too, as JS config is not type-checked and
// anything else must not fall back to a weaker check.
const parentProblems = (model: ResourceModel) =>
  (model.parents ?? []).flatMap(({ field: name, access }, index, parents) => {
    const field = Object.hasOwn(model.fields, name) ? model.fields[name]! : undefined
    return [
      ...(!field ? ['is not a field'] : field.type !== 'relation' ? [`is ${field.type}, not a relation`] : []),
      ...(field?.relation && field.relation.columns.length !== 1 ? ['is a relation of several columns (not implemented)'] : []),
      ...(access === 'read' || access === 'update' ? [] : [`needs "${String(access)}", not "read" or "update"`]),
      ...(parents.findIndex((parent) => parent.field === name) !== index ? ['is given twice'] : []),
    ].map((problem) => `parent "${name}" ${problem}`)
  })

const namedParentProblems = ({ parentNamedBy: named, fields }: ResourceModel) =>
  (named ? [named.resource, named.key] : []).flatMap((name) => (Object.hasOwn(fields, name) && fields[name]!.type === 'text' ? [] : [`parentNamedBy needs text fields, and "${name}" is none`]))

// A link joins two relations, each read by a `related()` term, so each must be one the filter can go through.
const linkProblems = (model: ResourceModel) => {
  if (!model.links) return []
  const [first, second] = model.links
  const problems = model.links.flatMap((name) => {
    const field = Object.hasOwn(model.fields, name) ? model.fields[name]! : undefined
    if (!field) return ['is not a field']
    if (!field.relation) return [`is ${field.type}, not a relation`]
    if (field.relation.columns.length !== 1) return ['is a relation of several columns (not implemented)']
    return field.filterable ? [] : ['is not filterable']
  }).map((problem) => `link ${problem}`)
  return first === second ? [...problems, 'link names one relation twice'] : problems
}

// A job writes an AI field through the API, after the write, from fields the model may see: text or an enum, empty until
// it is filled, and read from plain fields only, so that no fill feeds another or itself.
const aiProblems = (model: ResourceModel) =>
  Object.values(model.fields)
    .filter((field) => field.ai)
    .flatMap((field) => [
      ...(field.type === 'text' || field.type === 'enum' ? [] : [`is ${field.type}, not text or an enum`]),
      ...(field.nullable ? [] : ['must be optional(), empty until the job fills it']),
      ...(field.readOnly ? ['cannot be readOnly(), as the job writes it through the API'] : []),
      ...(field.sensitive ? ['cannot be sensitive'] : []),
      ...promptFields(field.ai!.prompt).flatMap((name) => {
        const read = Object.hasOwn(model.fields, name) ? model.fields[name]! : undefined
        if (!read) return [`reads "${name}", which is not a field`]
        if (name === field.name) return [`reads "${name}", itself`]
        if (read.ai) return [`reads "${name}", which is an AI field too`]
        return read.sensitive ? [`reads "${name}", which is sensitive`] : []
      }),
    ].map((problem) => `AI field "${field.name}" ${problem}`))

// A time rollup's rows are the database's to write: nothing that writes a record through the API fits it.
const bucketsProblems = (model: ResourceModel) => {
  if (!model.buckets) return []
  const writes = { softDelete: model.softDelete, position: model.position, author: model.author, openExisting: model.openExisting, parents: model.parents }
  return Object.entries(writes).flatMap(([option, value]) => (value === undefined ? [] : [`a time rollup cannot have .${option}(), as only the database writes its rows`]))
}

// A live resource refreshed by others' changes names at least one other resource and each once.
// The capture reads the key, tenant and soft delete fields of every change, so none of them can be left out of it.
const historyIgnoreProblems = (model: ResourceModel) =>
  (model.historyIgnore ?? []).flatMap((name) => {
    if (!model.fields[name]) return [`history ignores the unknown field "${name}"`]
    if ([...model.primaryKey, model.tenant, model.softDelete].includes(name)) return [`history cannot ignore the key, tenant or soft delete field "${name}"`]
    return []
  })

const liveReadsProblems = (model: ResourceModel) => {
  if (!model.liveReads) return []
  const reads = model.liveReads
  return [
    ...(reads.length === 0 ? ['names no resource'] : []),
    ...(reads.includes(model.name) ? ['names the resource itself'] : []),
    ...(new Set(reads).size !== reads.length ? ['names a resource twice'] : []),
  ].map((problem) => `live reads ${problem}`)
}

export const buildResourceModel = (state: ResourceState): ResourceModel => {
  const model = assembleModel(state)
  const events = state.events && buildEventModels(model, state.events)
  const problems = [...sensitiveProblems(model), ...encryptedProblems(model), ...fileProblems(model), ...sharedTargetProblems(model), ...positionProblems(model), ...parentProblems(model), ...namedParentProblems(model), ...linkProblems(model), ...aiProblems(model), ...openExistingProblems(model), ...checksProblems(model), ...computedProblems(model), ...bucketsProblems(model), ...derivedProblems(model), ...effectProblems(model), ...syncProblems(model, state.sync), ...liveReadsProblems(model), ...historyIgnoreProblems(model), ...lookupProblems(model, state.fields ?? {}), ...readerProblems(model), ...(events?.problems ?? [])]
  if (problems.length > 0) throw new Error(`Resource "${model.name}": ${problems.join('; ')}`)
  return events && events.events.length > 0 ? { ...model, events: events.events } : model
}

// A relation can store its key in columns that differ from its own name.
export const storedColumns = (field: FieldModel) => field.relation?.columns ?? [field.column]

export const ignoredColumns = (fields: FieldsInput = {}) =>
  Object.entries(fields)
    .filter(([, field]) => field === null)
    .map(([key]) => snakeCase(key))
