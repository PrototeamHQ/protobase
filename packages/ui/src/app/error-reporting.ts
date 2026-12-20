import type { Meta } from '@protobase/client'
import { firstPartyCodeKey } from '@protobase/schema/internal'
import { browserDataCollection, browserEvent } from './browser-event'

type Capture = (error: unknown, componentStack?: string, tags?: Readonly<Record<string, string>>, contexts?: Readonly<Record<string, Record<string, string>>>) => void

let loading: Promise<void> | undefined
let capture: Capture | undefined

/**
 * Sends the app's uncaught errors to the error tracker `/meta` names, with its release and tags, from the first call on; the Sentry SDK loads only
 * then, so an app without a DSN never loads it. Errors only, with no performance tracing and no session tracking,
 * collecting no user, cookies, headers, bodies or console lines, every event without its secrets and its URLs'
 * queries, and nothing for a session that ended (see `browserEvent`). An error none of whose stack frames is in the app's own scripts,
 * which their build marks (see `firstPartyCodeKey`), is not the app's and goes unreported; `protobase dev` serves no
 * built scripts, so there every error is reported.
 */
export const startErrorReporting = ({ dsn, environment, release, tags, urlQueries }: NonNullable<Meta['errorReporting']>) => {
  loading ??= import('@sentry/browser').then((sentry) => {
    sentry.init({
      dsn,
      ...(environment && { environment }),
      ...(release && { release }),
      ...(tags && { initialScope: { tags } }),
      dataCollection: browserDataCollection(urlQueries === true),
      // What the page wrote to the console can hold anything it was given
      beforeBreadcrumb: (breadcrumb) => (breadcrumb.category === 'console' ? null : breadcrumb),
      integrations: (defaults) => [
        ...defaults.filter((integration) => integration.name !== 'BrowserSession'),
        ...(import.meta.env?.DEV ? [] : [sentry.thirdPartyErrorFilterIntegration({ filterKeys: [firstPartyCodeKey], behaviour: 'drop-error-if-exclusively-contains-third-party-frames' })]),
      ],
      beforeSend: (event, hint) => browserEvent(event, hint, urlQueries === true),
    })
    capture = (error, componentStack, tags, contexts) => {
      const shown = { ...contexts, ...(componentStack && { react: { componentStack } }) }
      sentry.captureException(error, Object.keys(shown).length > 0 || tags ? { ...(Object.keys(shown).length > 0 && { contexts: shown }), ...(tags && { tags: { ...tags } }) } : undefined)
    }
  })
  return loading
}

/** Reports an error a boundary caught while drawing, with the components it was drawn in; nothing before error reporting started. */
export const reportRenderError = (error: unknown, componentStack?: string | null) => capture?.(error, componentStack ?? undefined)

/**
 * Reports an error the app handled but someone has to fix, such as the push service refusing the app, with `tags` of
 * its own beside the app's, such as the button it came from, and `contexts` that describe it, such as the app it was
 * about; nothing before error reporting started.
 */
export const reportError = (error: unknown, tags?: Readonly<Record<string, string>>, contexts?: Readonly<Record<string, Record<string, string>>>) => capture?.(error, undefined, tags, contexts)
