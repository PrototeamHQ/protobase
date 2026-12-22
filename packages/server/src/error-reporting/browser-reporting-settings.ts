import { checkDsn, checkTags, errorReleaseVariable, errorReportingVariable, type BrowserReportingSettings, type ErrorReportingOptions } from './error-reporting-settings'

/** The DSN the admin app's errors go to in place of the server's, when the config names none. */
export const browserReportingVariable = 'PROTOBASE_BROWSER_SENTRY_DSN'

/**
 * Where the admin app reports its errors, as `/api/meta` names it: the browser's own DSN (`errorReporting.browser.dsn`,
 * then `PROTOBASE_BROWSER_SENTRY_DSN`), else the server's, with the shared environment and release and the shared tags
 * and the browser's own. Off when `errorReporting` or its `browser` is `false`, or no DSN is set. A DSN that is no
 * http(s) URL with a public key and a project id, or a tag the tracker would drop, stops the server at startup.
 */
export const browserReportingSettings = (option: ErrorReportingOptions | false | undefined, env: Record<string, string | undefined>): BrowserReportingSettings | undefined => {
  if (option === false || option?.browser === false) return undefined
  const own = option?.browser?.dsn ?? env[browserReportingVariable]
  const shared = option?.dsn ?? env[errorReportingVariable]
  const dsn = (own?.trim() || shared)?.trim()
  if (!dsn) return undefined
  checkDsn(dsn, own?.trim() ? (option?.browser?.dsn === undefined ? browserReportingVariable : 'options.errorReporting.browser.dsn') : option?.dsn === undefined ? errorReportingVariable : 'options.errorReporting.dsn', { served: true })
  const environment = option?.environment?.trim()
  const release = (option?.release ?? env[errorReleaseVariable])?.trim()
  if (option?.tags) checkTags(option.tags)
  if (option?.browser?.tags) checkTags(option.browser.tags, 'options.errorReporting.browser.tags')
  const tags = { ...option?.tags, ...option?.browser?.tags }
  return { dsn, ...(environment && { environment }), ...(release && { release }), ...(Object.keys(tags).length > 0 && { tags }), ...(option?.browser?.urlQueries === true && { urlQueries: true as const }) }
}
