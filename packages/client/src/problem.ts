export type ProblemError = {
  code?: string
  message: string
  hint?: string
  span?: { start: number; end: number }
  field?: string
  /** Where inside the field's JSON value it is, as keys and indexes, such as `['name']`. */
  path?: (string | number)[]
  /** For an action's write, the input whose answer filled the value it is about, which its dialog shows it under. */
  input?: string
  /** For an invalid field value, the limit it broke, such as `{ max: 200 }` or a decimal's `{ precision, scale }`. */
  params?: Record<string, unknown>
  parameter?: string
  /** The index of the operation in a batch that this error belongs to. */
  operation?: number
}

export type ProblemDetails = {
  type: string
  title: string
  status: number
  detail?: string
  instance?: string
  /** The query parameter a filter or `order_by` error refers to. */
  parameter?: string
  errors?: ProblemError[]
  /** The index of the operation that failed, when the request was a batch. */
  operation?: number
  /** For a delete other records still point at: their resource, and its field pointing at the record, as far as the caller may know. */
  blockedBy?: { resource: string; field?: string }
  /** For a create refused by a resource's `.openExisting()` unique key: the key of the record holding those values, when the caller may read it. */
  existing?: { key: string }
  /** For `strong-sign-in-required`: how many minutes old the strong sign-in may be. */
  minutes?: number
  /** For a message that could not go out from the person's own mailbox: why, `not_linked`, `link_expired` or `not_configured`. */
  code?: string
  /** For a mailbox link that expired: its mail provider, such as `gmail`. */
  provider?: string
}

/** A non-2xx response, parsed from `application/problem+json`. */
export class ApiError extends Error {
  constructor(readonly problem: ProblemDetails) {
    super(problem.detail ?? problem.title)
    this.name = 'ApiError'
  }

  get status() {
    return this.problem.status
  }

  /** The problem slug, for example `invalid-filter` or `precondition-failed`. */
  get slug() {
    return this.problem.type.split(':').at(-1) ?? ''
  }

  /** For a batch: the index of the operation that failed, so the UI can name it. */
  get operation() {
    return this.problem.operation ?? this.errors.find((entry) => entry.operation !== undefined)?.operation
  }

  /** For a delete other records still point at: their resource, and the field to filter its list by. */
  get blockedBy() {
    return this.problem.blockedBy
  }

  /** For a create refused by a resource's `.openExisting()` unique key: the record holding those values, when the caller may read it. */
  get existing() {
    return this.problem.existing
  }

  get errors() {
    return this.problem.errors ?? []
  }

  /** Filter errors carry the span of the offending text, so the UI can underline it. */
  get filterErrors() {
    return this.slug === 'invalid-filter' ? this.errors : []
  }
}

/** `412`: the record changed since it was read. */
export class PreconditionFailedError extends ApiError {
  constructor(problem: ProblemDetails) {
    super(problem)
    this.name = 'PreconditionFailedError'
  }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError

const isProblem = (body: unknown): body is ProblemDetails =>
  typeof body === 'object' && body !== null && 'type' in body && 'status' in body

// A function's plain `422` answer `{ errors: { <field>: '<message>' } }`, such as a flow's call refusing an input
const inputMessages = (status: number, body: unknown) => {
  if (status !== 422 || typeof body !== 'object' || body === null || !('errors' in body)) return
  const { errors } = body
  if (typeof errors !== 'object' || errors === null || Array.isArray(errors)) return
  const entries = Object.entries(errors)
  return entries.length > 0 && entries.every(([, message]) => typeof message === 'string') ? (entries as Array<[string, string]>) : undefined
}

// A body that is no problem, as a function may answer: its input messages, each about the field it names, or a generic problem
const plainProblem = (response: Response, body: unknown): ProblemDetails => {
  const title = response.statusText || 'Request failed'
  const messages = inputMessages(response.status, body)
  if (!messages) return { type: 'urn:protobase:problem:unknown', title, status: response.status }
  return { type: 'urn:protobase:problem:invalid-input', title, status: response.status, detail: messages.map(([, message]) => message).join('; '), errors: messages.map(([field, message]) => ({ field, message })) }
}

/**
 * Turns a failed response into a typed error. A body that is not problem+json becomes a generic problem, but a `422`
 * whose JSON body is `{ errors: { <field>: '<message>' } }` becomes an `invalid-input` problem listing each message by its field.
 */
export const readProblem = async (response: Response) => {
  const isJson = response.headers.get('content-type')?.includes('json') ?? false
  const body: unknown = isJson ? await response.json() : undefined
  const problem = isProblem(body) ? body : plainProblem(response, body)
  return problem.status === 412 ? new PreconditionFailedError(problem) : new ApiError(problem)
}
