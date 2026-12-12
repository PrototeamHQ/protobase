import { badRequest } from '../problem'

type Issue = { message: string; path?: ReadonlyArray<PropertyKey | { key: PropertyKey }> }

type Result<Output> = { value: Output; issues?: undefined } | { issues: ReadonlyArray<Issue> }

/** A Standard Schema (https://standardschema.dev), such as a zod 4, Valibot or ArkType schema. */
export type StandardSchema<Output = unknown> = {
  readonly '~standard': {
    readonly version: 1
    readonly validate: (value: unknown) => Result<Output> | Promise<Result<Output>>
    readonly types?: { readonly input: unknown; readonly output: Output }
  }
}

const fieldOf = (issue: Issue) => (issue.path ?? []).map((part) => String(typeof part === 'object' ? part.key : part)).join('.')

/** A 400 problem with `code` as its slug, listing each issue by field and describing the first. */
export const invalid = (issues: ReadonlyArray<Issue>, code: string) => {
  const errors = issues.map((issue) => ({ field: fieldOf(issue), message: issue.message }))
  const first = errors[0]!
  return badRequest(code, `The request is invalid: ${first.field ? `${first.field}: ` : ''}${first.message}`, { errors })
}

/**
 * `value` checked against `schema` and typed by it, such as a query parameter or a parsed body; a value it refuses
 * throws a 400 problem with `code` as its slug, `invalid-body` unless given, and an `errors` list of `{ field, message }`.
 * The schema must check synchronously: one with asynchronous checks throws an error, as its answer is only known later.
 */
export const validate = <Output>(schema: StandardSchema<Output>, value: unknown, code = 'invalid-body'): Output => {
  const result = schema['~standard'].validate(value)
  if (result instanceof Promise) throw new Error('validate() takes a schema that checks synchronously; use readJson(request, schema) for one with asynchronous checks')
  if (result.issues) throw invalid(result.issues, code)
  return result.value
}
