import type { ErrorEvent, EventHint } from '@sentry/browser'
import { FailedCall, isSessionEnded } from '@protobase/client'
import { redactSecrets } from '@protobase/schema/internal'

/**
 * What the error tracker's SDK collects in the first place: no user, cookies, headers, bodies or local variables, and
 * no URL query parameters unless the app keeps them (`urlQueries`).
 */
export const browserDataCollection = (urlQueries: boolean) => ({
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: urlQueries,
  stackFrameVariables: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
})

// The keys whose value is a URL: the request's, and a breadcrumb's fetch or navigation
const urlKey = /^(url|from|to)$/

// Nested deeper than this is left as it is: an error event is shallow, and the limit keeps a cyclic value finite.
const maxDepth = 12

const withoutQuery = (url: string) => url.replace(/[?#].*$/s, '')

// The URL fields (the request's, and a breadcrumb's `url`, `from` and `to`) without their query and fragment, which can
// carry an OAuth code and state or a one-time code
const withoutQueries = (value: unknown, depth: number): unknown => {
  if (depth > maxDepth || typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) return value.map((item) => withoutQueries(item, depth + 1))
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, urlKey.test(key) && typeof item === 'string' ? withoutQuery(item) : withoutQueries(item, depth + 1)]))
}

// A failed call's report names it, by method and path, without a query or fragment a function's path may hold
const withFailedCall = (event: ErrorEvent, error: unknown): ErrorEvent => (error instanceof FailedCall ? { ...event, contexts: { ...event.contexts, call: { method: error.method, path: withoutQuery(error.path) } } } : event)

/**
 * What the admin app's error report sends: nothing for a session that ended; otherwise the event with a failed call's
 * method and path, without its credentials (see `redactSecrets`), without the request's cookies, body and query string,
 * and with every URL's query and fragment dropped unless the app keeps them (`urlQueries`), which `redactSecrets` then
 * still filters by name.
 */
export const browserEvent = (event: ErrorEvent, hint: EventHint, urlQueries: boolean): ErrorEvent | null => {
  // A session that ended asks the person to sign in again, no fault of the app's; another API's 401 is reported
  if (isSessionEnded(hint.originalException)) return null
  const scrubbed = redactSecrets(withFailedCall(event, hint.originalException))
  const shown = (urlQueries ? scrubbed : withoutQueries(scrubbed, 0)) as ErrorEvent
  if (!shown.request) return shown
  const { cookies: _cookies, data: _data, query_string: query, ...request } = shown.request
  return { ...shown, request: { ...request, ...(urlQueries && query !== undefined && { query_string: query }) } }
}
