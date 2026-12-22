import { isDatabaseError } from './error-handler'
import { badRequest } from './problem'
import type { Registry } from './registry'
import { writableFields, type RequestAccess } from './request-access'

// SQLSTATE 23514: a CHECK constraint, or a trigger raising check_violation, refused the write
const checkViolation = '23514'

// The constraint a check violation names; from the driver's own error when a wrapper keeps it as the cause
const constraintOf = (error: unknown): string | undefined => {
  if (!isDatabaseError(error)) return undefined
  if (error.constraint !== undefined) return error.constraint
  const cause = (error as { cause?: unknown }).cause
  return isDatabaseError(cause) ? cause.constraint : undefined
}

/**
 * The 400 of a write a check the config declares refused (`.checks()`): `invalid-record` whose one error names the check
 * as its `code`, with its label as the message, about its `field` and `path` when it names them and the whole record
 * (`_record`) otherwise, or when the caller cannot see that field (`seen`), as a rule's issue about one is, built from
 * the config alone, never from the database's message, detail
 * or hint. Any other error is undefined; a check violation naming a check no resource declares is logged by its name,
 * and keeps the generic 400 of the error handler.
 */
export const declaredCheckProblem = (registry: Registry, error: unknown, seen: FieldSeen = () => true) => {
  if (!isDatabaseError(error) || error.code !== checkViolation) return undefined
  const name = constraintOf(error)
  if (name === undefined) return undefined
  const entry = registry.entries.find((candidate) => Object.hasOwn(candidate.model.checks ?? {}, name))
  const check = entry?.model.checks?.[name]
  if (!entry || !check) {
    console.warn(`A database check the config does not declare refused a write: ${name}`)
    return undefined
  }
  const about = check.field === undefined || !seen(entry.name, check.field) ? { field: '_record' } : { field: check.field, ...(check.path && { path: check.path }) }
  return badRequest('invalid-record', `The database check ${name} refused the record`, { errors: [{ ...about, code: name, message: check.label }] })
}

/** `run`, with a write a declared check refused thrown as its 400 (see `declaredCheckProblem`). */
export const withDeclaredChecks = async <T>(registry: Registry, run: () => Promise<T>, seen?: FieldSeen): Promise<T> => {
  try {
    return await run()
  } catch (error) {
    throw declaredCheckProblem(registry, error, seen) ?? error
  }
}

/** Whether the caller sees `field` of `resource` on its form: they may read it, or write it. */
export type FieldSeen = (resource: string, field: string) => boolean

/** `FieldSeen` for the caller of `access`, and of the resources a batch resolved access for. */
export const seenBy =
  (accesses: (resource: string) => RequestAccess | undefined): FieldSeen =>
  (resource, field) => {
    const access = accesses(resource)
    return access !== undefined && (Object.hasOwn(access.readable.fields, field) || writableFields(access, 'create').includes(field) || writableFields(access, 'update').includes(field))
  }
