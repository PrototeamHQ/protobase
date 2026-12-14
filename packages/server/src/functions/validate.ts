import { badRequest } from '../problem'

type Issue = { message: string; path?: ReadonlyArray<PropertyKey | { key: PropertyKey }> }

type Result<Output> = { value: Output; issues?: undefined } | { issues: ReadonlyArray<Issue> }

/** A Standard Schema (https://standardschema.dev), such as a zod 4, Valibot or ArkType schema. */
export type StandardSchema<Output = unknown> = {
  readonly '~standard': {
    readonly version: 1
    readonly vendor?: string
    readonly validate: (value: unknown) => Result<Output> | Promise<Result<Output>>
    /** Its JSON Schema (https://standardschema.dev/json-schema), which documents a function's input; zod has it from 4.2. */
    readonly jsonSchema?: { readonly input: (options: { target: 'draft-2020-12'; libraryOptions?: Record<string, unknown> }) => Record<string, unknown> }
    readonly types?: { readonly input: unknown; readonly output: Output }
  }
}

const fieldOf = (issue: Issue) => (issue.path ?? []).map((part) => String(typeof part === 'object' ? part.key : part)).join('.')

/** The value a schema parsed, or a 400 problem with `code` as its slug, listing each issue by field and describing the first. */
const parsed = <Output>(result: Result<Output>, code: string): Output => {
  if (!result.issues) return result.value
  const errors = result.issues.map((issue) => ({ field: fieldOf(issue), message: issue.message }))
  const first = errors[0]!
  throw badRequest(code, `The request is invalid: ${first.field ? `${first.field}: ` : ''}${first.message}`, { errors })
}

/**
 * `value` checked against `schema` and typed by it, such as a header or a parsed body; a value it refuses
 * throws a 400 problem with `code` as its slug, `invalid-body` unless given, and an `errors` list of `{ field, message }`.
 * The schema must check synchronously: one with asynchronous checks throws an error, as its answer is only known later.
 */
export const validate = <Output>(schema: StandardSchema<Output>, value: unknown, code = 'invalid-body'): Output => {
  const result = schema['~standard'].validate(value)
  if (result instanceof Promise) {
    // Nobody waits for the answer, so a check that fails later must not count as an unhandled rejection.
    result.catch(() => {})
    throw new Error('validate() takes a schema that checks synchronously; use the query or body option of defineFunction, or readJson(request, schema), for one with asynchronous checks')
  }
  return parsed(result, code)
}

/** `validate` for a schema that may check asynchronously. */
export const validateAsync = async <Output>(schema: StandardSchema<Output>, value: unknown, code = 'invalid-body'): Promise<Output> =>
  parsed(await schema['~standard'].validate(value), code)
