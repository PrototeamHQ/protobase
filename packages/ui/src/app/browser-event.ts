import type { ErrorEvent, EventHint } from '@sentry/browser'
import { FailedCall, isApiError } from '@protobase/client'
import { redactSecrets } from '@protobase/schema/internal'

/** What the error tracker's SDK collects in the first place: no user, cookies, headers, bodies, URL queries or local variables. */
export const browserDataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  stackFrameVariables: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
}

// The keys whose value is a URL: the request's, and a breadcrumb's fetch or navigation
const urlKey = /^(url|from|to)$/

// Nested deeper than this is left as it is: an error event is shallow, and the limit keeps a cyclic value finite.
const maxDepth = 12

const withoutQuery = (url: string) => url.replace(/[?#].*$/s, '')

// Every URL without its query and fragment, which can carry an OAuth code and state or a one-time code
const withoutQueries = (value: unknown, depth: number): unknown => {
  if (depth > maxDepth || typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) return value.map((item) => withoutQueries(item, depth + 1))
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, urlKey.test(key) && typeof item === 'string' ? withoutQuery(item) : withoutQueries(item, depth + 1)]))
}

// A session that ended is the reader's to sign in again, no fault of the app's
const sessionEnded = (error: unknown) => isApiError(error) && error.status === 401

// A failed call's report names it, by method and path
const withFailedCall = (event: ErrorEvent, error: unknown): ErrorEvent => (error instanceof FailedCall ? { ...event, contexts: { ...event.contexts, call: { method: error.method, path: error.path } } } : event)

/**
 * What the admin app's error report sends: nothing for a session that ended; otherwise the event with a failed call's
 * method and path, without its credentials (see `redactSecrets`), without the request's cookies, body and query string,
 * and with every URL's query and fragment dropped.
 */
export const browserEvent = (event: ErrorEvent, hint: EventHint): ErrorEvent | null => {
  if (sessionEnded(hint.originalException)) return null
  const shown = withoutQueries(redactSecrets(withFailedCall(event, hint.originalException)), 0) as ErrorEvent
  if (!shown.request) return shown
  const { cookies: _cookies, data: _data, query_string: _query, ...request } = shown.request
  return { ...shown, request }
}
