// What a secret is replaced with.
const redacted = '[Filtered]'

// Header, cookie, field and query parameter names whose values are credentials; `sig` signs file download URLs, `code`
// is an OAuth sign-in's or a one-time code, and a DSN holds a tracker's key. An OAuth `state` is filtered in URLs.
const secretName = /authorization|cookie|passw|secret|token|api[-_]?key|credential|session|csrf|signature|^sig$|private[-_]?key|^code$|signup[-_]?code|dsn/i

// Query parameters a text names that hold credentials, in a message or a breadcrumb, whatever key holds the text
const secretParam = /([?&#](?:code|state|token|access_token|refresh_token|id_token|password|api_key|sig)=)[^&#\s"']*/gi

// The keys whose string values are URLs or query strings, as error events name them.
const urlKeys = new Set(['url', 'query_string', 'from', 'to'])

// Nested deeper than this is left as it is: an error event is shallow, and the limit keeps a cyclic value finite.
const maxDepth = 12

const redactQuery = (query: string) =>
  query.replace(/(^|&)([^=&]*)=([^&]*)/g, (pair, separator: string, name: string) => (secretName.test(name) ? `${separator}${name}=${redacted}` : pair))

const redactUrl = (url: string) => {
  const start = url.indexOf('?')
  if (start === -1) return url
  const end = url.indexOf('#', start)
  const query = end === -1 ? url.slice(start + 1) : url.slice(start + 1, end)
  return `${url.slice(0, start + 1)}${redactQuery(query)}${end === -1 ? '' : url.slice(end)}`
}

/**
 * A text without the credentials written in it: the password of a URL's `user:password@`, a `Bearer` or `Basic`
 * token, and a credential's query parameter, such as an OAuth `code` or `state`.
 */
export const redactText = (text: string) =>
  text
    // The user part may be empty, as in `redis://:password@host`; neither part runs past a path, query or fragment
    .replace(/(\/\/[^\s/?#:@]*):[^\s/?#@]*@/g, `$1:${redacted}@`)
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${redacted}`)
    .replace(secretParam, `$1${redacted}`)

const redactValue = (key: string, value: unknown, depth: number): unknown => {
  if (secretName.test(key)) return redacted
  if (typeof value === 'string' && urlKeys.has(key)) return redactText(key === 'query_string' ? redactQuery(value) : redactUrl(value))
  return redactWithin(value, depth + 1)
}

const redactWithin = (value: unknown, depth: number): unknown => {
  if (typeof value === 'string') return redactText(value)
  if (depth > maxDepth || typeof value !== 'object' || value === null) return value
  // A list of [name, value] pairs, as a query string or headers can be.
  if (Array.isArray(value)) {
    return value.map((item) => (Array.isArray(item) && item.length === 2 && typeof item[0] === 'string' ? [item[0], redactValue(item[0], item[1], depth)] : redactWithin(item, depth + 1)))
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactValue(key, item, depth)]))
}

/**
 * A copy of an error event, or any plain value, without the credentials it carries: the value of every key that names
 * one (authorization headers, cookies, passwords, tokens, API keys, codes, DSNs), every such query parameter in a URL,
 * and the credentials written inside any text (see `redactText`).
 */
export const redactSecrets = <T>(value: T): T => redactWithin(value, 0) as T
