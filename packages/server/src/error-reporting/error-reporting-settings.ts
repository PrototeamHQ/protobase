import { checkedUrl } from '../checked-url'

/**
 * `dsn`: where the app's errors go, the DSN of a project in Sentry or a tracker that speaks its protocol (Bugsink,
 * GlitchTip, ...). Falls back to `PROTOBASE_SENTRY_DSN`. `environment` names the deployment in the tracker; the
 * tracker's own default (`production`) without it. `release` names the version deployed, such as its commit, which
 * the tracker groups errors by; falls back to `PROTOBASE_SENTRY_RELEASE`. `tags` go on every error, the server's and
 * the browser's, such as `{ app: 'console' }` to tell apart the apps that share a project. `browser` sends the admin
 * app's errors to a project of their own, with tags of their own besides (see `BrowserReportingOptions`).
 */
export type ErrorReportingOptions = { dsn?: string; environment?: string; release?: string; tags?: Record<string, string>; browser?: BrowserReportingOptions | false }

/**
 * Where the admin app's errors go when not to the server's project: `dsn`, falling back to
 * `PROTOBASE_BROWSER_SENTRY_DSN`, then to the server's DSN; `tags` go on them besides the shared ones, such as
 * `{ page: 'console' }`. `false` keeps the browser from reporting while the server does. Its reports leave out every
 * URL's query and fragment, which can hold an OAuth code or a one-time code; `urlQueries: true` keeps them, their
 * credential parameters still filtered by name.
 */
export type BrowserReportingOptions = { dsn?: string; tags?: Record<string, string>; urlQueries?: boolean }

/** Error reporting that is on: the server's and the admin app's errors go to `dsn`, with the release and tags. */
export type ErrorReportingSettings = { dsn: string; environment?: string; release?: string; tags?: Record<string, string> }

/** The admin app's error reporting, as `/api/meta` names it: with `urlQueries`, its URLs keep their queries, filtered by name. */
export type BrowserReportingSettings = ErrorReportingSettings & { urlQueries?: true }

export const errorReportingVariable = 'PROTOBASE_SENTRY_DSN'

/** The version deployed, which every error names, when the config does not. */
export const errorReleaseVariable = 'PROTOBASE_SENTRY_RELEASE'

// Sentry's rules for a tag: a key of up to 32 letters, digits and `_ . : -`, a value of up to 200 characters on one line
const tagKey = /^[A-Za-z0-9_.:-]{1,32}$/

/** Refuses a tag the tracker would drop: a key that is none, or a value that is empty, too long or on more lines than one. */
export const checkTags = (tags: Record<string, string>, source = 'options.errorReporting.tags') => {
  for (const [key, value] of Object.entries(tags)) {
    if (!tagKey.test(key)) throw new Error(`${source}: "${key}" is no tag name, which is up to 32 letters, digits and _ . : -`)
    if (typeof value !== 'string' || value.trim() === '' || value.length > 200 || /[\n\r]/.test(value)) throw new Error(`${source}.${key} must be text of one line, from 1 to 200 characters`)
  }
}

/**
 * Refuses a DSN that is no http(s) URL with a public key and a project id, without printing it; `source` names where
 * it was set. With `served`, the DSN `/api/meta` gives every browser, a secret key in it is refused too.
 */
export const checkDsn = (dsn: string, source: string, { served = false }: { served?: boolean } = {}) => {
  const url = new URL(checkedUrl(dsn, source))
  if (!url.username) throw new Error(`${source} has no public key; copy the DSN from the project's settings in the error tracker`)
  if (served && url.password) throw new Error(`${source} holds a secret key, which every browser of the app would get; use the DSN without it, as the error tracker's settings give it for browsers`)
  if (!/\/\d+$/.test(url.pathname)) throw new Error(`${source} does not end with a project id; copy the DSN from the project's settings in the error tracker`)
}

/**
 * The error reporting settings, when a DSN is set and the option is not `false`; off otherwise. A DSN that is no
 * http(s) URL with a public key and a project id stops the server at startup, without printing the DSN.
 */
export const errorReportingSettings = (option: ErrorReportingOptions | false | undefined, env: Record<string, string | undefined>): ErrorReportingSettings | undefined => {
  if (option === false) return undefined
  const dsn = (option?.dsn ?? env[errorReportingVariable])?.trim()
  if (!dsn) return undefined
  checkDsn(dsn, option?.dsn === undefined ? errorReportingVariable : 'options.errorReporting.dsn')
  const environment = option?.environment?.trim()
  const release = (option?.release ?? env[errorReleaseVariable])?.trim()
  const tags = option?.tags
  if (tags) checkTags(tags)
  return { dsn, ...(environment && { environment }), ...(release && { release }), ...(tags && Object.keys(tags).length > 0 && { tags }) }
}
