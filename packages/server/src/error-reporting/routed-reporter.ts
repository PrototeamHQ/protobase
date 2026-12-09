import { errorOrigin, type IsAppFile } from './error-origin'
import type { ErrorReporter } from './sentry-reporter'

export type ReporterRoutes = {
  /** The reporter to the app's DSN. */
  app?: ErrorReporter
  /** The reporter to the framework's DSN: without it, `app` takes every error. */
  framework?: ErrorReporter
  /** Whether `app` takes the framework's errors as well while `framework` takes them. */
  frameworkToApp?: boolean
  isAppFile: IsAppFile
}

/**
 * A reporter that sends each error by whose it is (`errorOrigin`): the app's to `app`, the rest to `framework`, and to
 * `app` too with `frameworkToApp`. Without a framework reporter it is `app` itself; `undefined` without either.
 */
export const routedReporter = ({ app, framework, frameworkToApp = false, isAppFile }: ReporterRoutes): ErrorReporter | undefined => {
  if (!framework) return app
  const targets = (error: unknown) => {
    if (errorOrigin(error, isAppFile) === 'app') return [app]
    return frameworkToApp ? [framework, app] : [framework]
  }
  return {
    report: (error, request) => {
      for (const target of targets(error)) target?.report(error, request)
    },
    flush: async (timeoutMs) => (await Promise.all([framework.flush(timeoutMs), app?.flush(timeoutMs) ?? true])).every(Boolean),
  }
}
