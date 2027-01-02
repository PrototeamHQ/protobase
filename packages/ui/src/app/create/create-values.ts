import type { FieldModel, ResourceModel } from '@protobase/schema'
import { toDraft, toFieldDraft, toPatchValue } from '../../live/field-values'

/** A value held by the form: text or a boolean, or a chosen record for relations. */
export type Draft = Record<string, unknown>

export type Chosen = { key: string; label: string }

export const isChosen = (value: unknown): value is Chosen => typeof value === 'object' && value !== null && 'key' in value

/** A chosen record's key as the API takes it: a number when the target's key is an integer. */
export const keyValue = (target: ResourceModel | undefined, key: string) => {
  const type = target?.primaryKey.length === 1 ? target.fields[target.primaryKey[0]!]?.type : undefined
  return type === 'integer' ? Number(key) : key
}

/**
 * The JSON body for `POST`: only what the user filled in, so the database applies defaults to the rest
 * and the server reports what is still required.
 */
export const createBody = (model: ResourceModel, resources: Record<string, ResourceModel>, draft: Draft) =>
  Object.fromEntries(
    Object.entries(draft).flatMap(([name, value]) => {
      const field = model.fields[name]
      if (!field) return []
      // A relation left empty by choice goes as such, where a default would fill it otherwise
      if (isChosen(value)) return [[name, value.key === '' ? null : keyValue(resources[field.relation?.resource ?? ''], value.key)]]
      if (field.type === 'boolean') return [[name, Boolean(value)]]
      if (field.type === 'file') return value ? [[name, toPatchValue(field, value)]] : []
      if (String(value).trim() === '') return []
      return [[name, toPatchValue(field, value)]]
    }),
  )

/** A field is required when it can be neither empty nor filled in by a default. */
export const isRequired = (field: FieldModel) => !field.nullable && !field.default && field.type !== 'boolean'

/**
 * A value the address gives as text, as the form holds it: a relation as a chosen record named by its key until its
 * name has loaded, a boolean as one.
 */
export const givenValue = (field: FieldModel, value: string): unknown => {
  if (field.type === 'relation') return { key: value, label: value } satisfies Chosen
  if (field.type === 'boolean') return value === 'true'
  return value
}

const numeric = new Set(['integer', 'bigint', 'decimal'])

/**
 * A number field's literal default, which its empty input shows as a placeholder rather than as its value: typing into a
 * prefilled `0` would add to it, and the create applies the default to an empty field.
 */
export const numberDefault = (field: FieldModel) => {
  if (!numeric.has(field.type) || !field.default || !('value' in field.default)) return undefined
  const value = field.default.value
  return value === null || value === undefined ? undefined : String(value)
}

/**
 * The form's starting values: the values the address gives (`/notes/new?listing_id=42`), for the `fields` the form has,
 * else literal defaults from `/meta`, but for numbers. Database defaults stay empty so the database fills them.
 */
export const initialDraft = (model: ResourceModel, fields: readonly string[], given: Readonly<Record<string, string>> = {}): Draft =>
  Object.fromEntries(
    fields.flatMap((name) => {
      const field = model.fields[name]
      if (!field) return []
      if (Object.hasOwn(given, name)) return [[name, givenValue(field, given[name]!)]]
      const fallback = field.default
      if (numberDefault(field) !== undefined) return []
      if (!fallback || !('value' in fallback) || fallback.value === null || fallback.value === undefined) return []
      return [[name, typeof fallback.value === 'boolean' ? fallback.value : toDraft(fallback.value)]]
    }),
  )

/** The answers a form opens with, as it holds them: a file as the record's field gives it, the rest as their editors do. */
export const openedDraft = (model: ResourceModel, answers: Readonly<Record<string, unknown>>): Draft =>
  Object.fromEntries(Object.entries(answers).flatMap(([name, value]) => {
    const field = model.fields[name]
    if (!field || value === null || value === undefined) return []
    return [[name, field.type === 'file' ? value : toFieldDraft(field, value)]]
  }))

/** Whether the answer `name` is still as the form opened with it, and so as the API wrote it, not as the reader's language does. */
export const isUntouched = (draft: Draft, opened: Draft, name: string) => Object.hasOwn(opened, name) && draft[name] === opened[name]

/** `body` with each answer that is still as it `opened` sent as it was given, so a number is not read again in the reader's language. */
export const untouchedAnswers = (model: ResourceModel, body: Record<string, unknown>, draft: Draft, opened: Draft, answers: Readonly<Record<string, unknown>>) =>
  Object.fromEntries(Object.entries(body).map(([name, value]) => [name, isUntouched(draft, opened, name) && model.fields[name]?.type !== 'file' ? answers[name] : value]))

export const hasDatabaseDefault = (field: FieldModel) => Boolean(field.default && 'db' in field.default)

/** The body with each field of `emptied` sent empty: `false` for a boolean, `null` where it may be, else left out for its default. */
export const emptiedBody = (model: ResourceModel, body: Record<string, unknown>, emptied: ReadonlySet<string>) =>
  Object.fromEntries([
    ...Object.entries(body).filter(([name]) => !emptied.has(name)),
    ...[...emptied].flatMap((name): Array<[string, unknown]> => {
      const field = model.fields[name]
      if (!field) return []
      if (field.type === 'boolean') return [[name, false]]
      return field.nullable ? [[name, null]] : []
    }),
  ])
