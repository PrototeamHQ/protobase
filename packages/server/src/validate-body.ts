import type { FieldModel } from '@protobase/schema'
import type { z } from 'zod'
import { maskEncrypted } from './encryption/mask-stored'
import { badRequest } from './problem'
import { writableFields, type RequestAccess } from './request-access'
import type { Row } from './types'

/**
 * `params` is the limit an invalid value broke, such as `{ max: 200 }` or a decimal's `{ precision, scale }`, so a client
 * can word the problem itself; `path` is where inside a JSON value it is, as keys and indexes.
 */
export type FieldError = { field: string; code: 'unknown-field' | 'read-only' | 'required' | 'invalid-value' | 'invalid-record'; message: string; params?: Record<string, unknown>; path?: (string | number)[] }

// Where inside the value an issue is: its keys and indexes, none when it is about the value as a whole
const pathOf = (path: readonly PropertyKey[] | undefined) => {
  const keys = (path ?? []).filter((key): key is string | number => typeof key === 'string' || typeof key === 'number')
  return keys.length > 0 ? { path: keys } : {}
}

/** The 400 for `errors` in a create or update body, naming the first. */
export const fail = (errors: FieldError[]) =>
  badRequest('invalid-record', `The request body is invalid: ${errors[0]!.field}: ${errors[0]!.message}`, { errors })

const paramsOf = (issue: z.core.$ZodIssue): Record<string, unknown> | undefined => {
  if (issue.code === 'too_small') return { min: Number(issue.minimum) }
  if (issue.code === 'too_big') return { max: Number(issue.maximum) }
  if (issue.code === 'custom') return issue.params
  return undefined
}

const invalidValue = (field: string, issue: z.core.$ZodIssue): FieldError => {
  const params = paramsOf(issue)
  return { field, code: 'invalid-value', message: issue.message, ...(params && { params }), ...pathOf(issue.path) }
}

const unknownField = (name: string): FieldError => ({ field: name, code: 'unknown-field', message: `Unknown field "${name}"` })

/** Refuses a field the caller may not name in this request as `validateBody` refuses an unknown one. */
export const refuseUnknownField = (name: string) => {
  throw fail([unknownField(name)])
}

const isObject = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)

const reserved = ['etag', 'permissions']

// An empty text is no value: a text field that may not be null treats it as missing, so it cannot be stored as ''
const isEmptyText = (field: FieldModel, value: unknown) => field.type === 'text' && !field.nullable && value === ''

/**
 * Whether a create must give the field, as `validateBody` decides when it is missing: the database supplies no value,
 * it may not be null, and its schema has no default of its own (`.default()`).
 */
export const requiredOnCreate = (field: FieldModel, schema: z.ZodType) => !(field.default && 'db' in field.default) && !field.nullable && !schema.safeParse(undefined).success

/**
 * Checks a create or update body for this caller. A field the caller can neither read nor write is an unknown field, one
 * they can read but not write is read-only (the tenant column and the API's own `etag` and `permissions` keys are always
 * read-only), and a write-only one (see `writableFields`) is written like any other; every provided value goes through
 * its field's zod schema, then `.validate()` rules run on the result. An empty text for a text field that may not be null
 * counts as not given: a create fills in its default or reports it required, an update reports it required. Only the values written are checked, so a stored '' still reads.
 * Returns only the values to write: on create the defaults are filled in, on update only the provided fields.
 * `current` is the stored record an update merges into for `.validate()` rules, which get a set encrypted field of it as
 * `encrypted`: they see an encrypted value as text only when this write gives it.
 */
export const validateBody = (access: RequestAccess, mode: 'create' | 'update', body: unknown, current: Row = {}) => checkRules(access, mode, validateFields(access, mode, body), current)

/** `validateBody` without its `.validate()` rules, for a write that changes the values before `checkRules` sees them. */
export const validateFields = (access: RequestAccess, mode: 'create' | 'update', body: unknown) => {
  if (!isObject(body)) throw badRequest('invalid-record', 'The request body must be a JSON object')
  const { entry, readable: model, full } = access
  const writable = new Set(writableFields(access, mode))
  const errors: FieldError[] = []
  const values: Row = {}

  for (const name of Object.keys(body)) {
    if (reserved.includes(name) && !Object.hasOwn(model.fields, name)) {
      errors.push({ field: name, code: 'read-only', message: name === 'etag' ? 'The version is not part of the body; send it in the If-Match header' : `"${name}" is read-only` })
    } else if (!Object.hasOwn(model.fields, name) && !writable.has(name)) errors.push(unknownField(name))
    else if (!writable.has(name) || name === full.tenant) errors.push({ field: name, code: 'read-only', message: `"${name}" is read-only` })
  }
  if (errors.length > 0) throw fail(errors)

  for (const [name, source] of Object.entries(entry.source.state.fields ?? {})) {
    const field = full.fields[name]
    if (!source || !field || !writable.has(name) || name === full.tenant) continue
    const empty = Object.hasOwn(body, name) && isEmptyText(field, body[name])
    if (empty && mode === 'update') {
      errors.push({ field: name, code: 'required', message: `"${name}" is required` })
      continue
    }
    const provided = Object.hasOwn(body, name) && !empty
    if (!provided && mode === 'update') continue
    if (!provided && field.default && 'db' in field.default) continue
    const parsed = source.schema.safeParse(provided ? body[name] : undefined)
    if (parsed.success) {
      if (parsed.data !== undefined) values[name] = parsed.data
      continue
    }
    if (!provided && field.nullable) continue
    if (!provided) errors.push({ field: name, code: 'required', message: `"${name}" is required` })
    else errors.push(...parsed.error.issues.map((issue) => invalidValue(name, issue)))
  }
  if (errors.length > 0) throw fail(errors)
  return values
}

/** Runs the `.validate()` rules on `values` merged into `current`, as `validateBody` does, and gives `values` back. */
export const checkRules = (access: RequestAccess, mode: 'create' | 'update', values: Row, current: Row = {}) => {
  const { entry, readable: model, full } = access
  const writable = new Set(writableFields(access, mode))
  const merged = { ...maskEncrypted(full, current), ...values }
  const issues = entry.source.validators.flatMap((validate) => validate(merged) ?? [])
  const named = (field: string) => Object.hasOwn(model.fields, field) || writable.has(field)
  if (issues.length > 0) throw fail(issues.map((issue): FieldError => (named(issue.field) ? { field: issue.field, code: 'invalid-record', message: issue.message, ...pathOf(issue.path) } : { field: '_record', code: 'invalid-record', message: issue.message })))
  return values
}
