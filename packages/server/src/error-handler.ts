import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { QueryError, type QueryErrorCode } from '@protobase/query'
import { ConnectionsBusy, connectionsBusyProblem } from './connections-busy'
import { HttpProblem, problemResponse } from './problem'
import { StatementTimeout, statementTimeoutSlug } from './statement-timeout'

const titles: Record<number, string> = {
  400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed',
  409: 'Conflict', 413: 'Payload Too Large', 415: 'Unsupported Media Type', 500: 'Internal Server Error',
}

const queryStatus: Partial<Record<QueryErrorCode, number>> = {
  missing_tenant: 403,
  no_statistics: 409,
  missing_extension: 501,
}

/** The problem a query-layer refusal, such as an unknown field or an out-of-range option, stands for. */
export const queryProblem = (error: QueryError) => {
  const status = queryStatus[error.code] ?? 400
  return new HttpProblem(status, error.code.replaceAll('_', '-'), titles[status] ?? 'Not Implemented', error.message)
}

/** An error from the database driver, pg's: its SQLSTATE, and the table and constraint it names, when it names them. */
type DatabaseError = { code: string; message: string; table?: string; schema?: string; constraint?: string }

export const isDatabaseError = (error: unknown): error is DatabaseError =>
  error instanceof Error && /^[0-9A-Z]{5}$/.test(String((error as unknown as { code?: unknown }).code))

/** The 409 of a unique violation, with the key of the record holding the values (`existing.key`) when the caller may read it. */
export const takenProblem = (key?: string) =>
  new HttpProblem(409, 'conflict', 'Conflict', 'A record with the same unique value already exists', key === undefined ? {} : { existing: { key } })

/** The slug of the 503 a write gets while the database is read-only, as during a deploy's write freeze. */
export const readOnlySlug = 'read-only'

// PgBouncer's safe-shutdown refusal of a client asking for a server connection; its SQLSTATE 08P01 also covers login refusals.
const POOLER_SHUTDOWN_MESSAGE = 'server shutting down'
// PgBouncer's refusal while it waits `server_login_retry` after a failed server login, with that login's error after the prefix.
const POOLER_CACHED_LOGIN_ERROR = 'server login has been failing, cached error: '
const POOLER_LOGIN_RETRY_SUFFIX = ' (server_login_retry)'
// Postgres's 57P03 and 57P01 login refusals while it recovers from a crash, starts up, has not yet reached a consistent
// recovery state, or shuts down.
const RESTARTING_LOGIN_MESSAGES = new Set([
  'the database system is in recovery mode',
  'the database system is starting up',
  'the database system is not yet accepting connections',
  'the database system is shutting down',
])

// The pooler's cached login error, when the login it cached was refused by a restarting Postgres.
const isPoolerCachedRestart = (message: string) => {
  if (!message.startsWith(POOLER_CACHED_LOGIN_ERROR)) return false
  const cached = message.slice(POOLER_CACHED_LOGIN_ERROR.length)
  const login = cached.endsWith(POOLER_LOGIN_RETRY_SUFFIX) ? cached.slice(0, -POOLER_LOGIN_RETRY_SUFFIX.length) : cached
  return RESTARTING_LOGIN_MESSAGES.has(login)
}

// SQLSTATE 57P01 and 57P03: Postgres is shutting down or starting up; 08P01 with the pooler's shutdown message: the pooler is,
// and 08P01 with the pooler's cached login error of a restarting Postgres: Postgres is, seen through the pooler.
const isRestarting = (error: DatabaseError) =>
  error.code === '57P01' ||
  error.code === '57P03' ||
  (error.code === '08P01' && (error.message === POOLER_SHUTDOWN_MESSAGE || isPoolerCachedRestart(error.message)))

// The 503 of a database that is briefly unavailable: the request can be sent again shortly.
const retryShortly = (slug: string, detail: string) => new HttpProblem(503, slug, 'Service Unavailable', detail, {}, { 'Retry-After': '5' })

// Constraint and column names are left out: they can name a column the caller may not see.
const databaseProblem = (error: DatabaseError): HttpProblem | undefined => {
  // SQLSTATE 25006: the database is read-only, as during a deploy's write freeze; the write can be sent again shortly.
  if (error.code === '25006') return retryShortly(readOnlySlug, 'The app is read-only while it is being updated')
  if (isRestarting(error)) return retryShortly('database-restarting', 'The database is restarting')
  // SQLSTATE 57014: Postgres stopped a query at its statement timeout; the error handler names the request that ran it.
  if (error.code === '57014') return new HttpProblem(504, statementTimeoutSlug, 'Gateway Timeout', 'A query ran longer than its statement timeout, so the database stopped it')
  if (error.code === '23505') return takenProblem()
  if (error.code === '23P01') return new HttpProblem(409, 'conflict', 'Conflict', 'The record conflicts with another record under an exclusion constraint')
  if (error.code === '23503') return new HttpProblem(409, 'conflict', 'Conflict', 'The record points at, or is pointed at by, another record')
  // SQLSTATE 40P01: two writes locked the same records in opposite orders; Postgres rolled this one back, nothing written.
  if (error.code === '40P01') return new HttpProblem(409, 'conflict', 'Conflict', 'The record was written at the same time as another; send it again')
  if (error.code === '23502') return new HttpProblem(400, 'invalid-record', 'Bad Request', 'A required column has no value')
  if (error.code === '23514') return new HttpProblem(400, 'invalid-record', 'Bad Request', 'A check constraint rejected the record')
  if (error.code.startsWith('22')) return new HttpProblem(400, 'invalid-value', 'Bad Request', 'A value has the wrong format for its column')
  return undefined
}

/** The problem an error stands for, when it is one the API knows how to report; unknown errors give `undefined`. */
export const problemOf = (error: unknown): HttpProblem | undefined =>
  error instanceof HttpProblem ? error
  : error instanceof QueryError ? queryProblem(error)
  : error instanceof HTTPException ? new HttpProblem(error.status, 'http-error', titles[error.status] ?? 'Error', error.message)
  : error instanceof SyntaxError ? new HttpProblem(400, 'malformed-json', 'Bad Request', 'The request body is not valid JSON')
  : isDatabaseError(error) ? databaseProblem(error)
  : error instanceof ConnectionsBusy ? connectionsBusyProblem(error, 'The query')
  : undefined

/** Whether `error` is the read-only 503 of a deploy's write freeze: an expected condition, not a fault to report. */
export const isReadOnly = (error: unknown) => problemOf(error)?.slug === readOnlySlug

// A stopped query's 504 names the request that ran it and the limit it ran into, unless it already names what ran.
const namedTimeout = (problem: HttpProblem, c: Context, statementTimeoutMs?: number) =>
  problem instanceof StatementTimeout
    ? problem
    : new StatementTimeout(`${c.req.method} ${c.req.path}`, statementTimeoutMs === undefined ? { kind: 'database' } : { kind: 'request', ms: statementTimeoutMs }, problem.extras)

/**
 * The single place where errors become responses: RFC 9457 problems, never raw error messages for unexpected failures.
 * Unexpected failures go to `onUnhandledError` as well, and so do a query stopped at its statement timeout
 * (`statementTimeoutMs`, the requests' own, when they set one) and a request that found every database connection
 * busy, as the problem that names the request.
 */
export const createErrorHandler = (onUnhandledError?: (error: unknown, request?: Request) => void, statementTimeoutMs?: number) => (error: Error, c: Context) => {
  if (error instanceof ConnectionsBusy) {
    const named = connectionsBusyProblem(error, `${c.req.method} ${c.req.path}`)
    onUnhandledError?.(named, c.req.raw)
    return problemResponse(named, c.req.path)
  }
  const known = problemOf(error)
  if (known?.slug === statementTimeoutSlug) {
    const named = namedTimeout(known, c, statementTimeoutMs)
    onUnhandledError?.(named, c.req.raw)
    return problemResponse(named, c.req.path)
  }
  if (known) return problemResponse(known, c.req.path)
  onUnhandledError?.(error, c.req.raw)
  return problemResponse(new HttpProblem(500, 'internal-error', titles[500]!, 'The server failed to handle the request'), c.req.path)
}
