import { checkDsn } from './error-reporting-settings'

/** The DSN that takes the errors of Protobase and the host it runs on, such as a platform's own (`errorOrigin`). */
export const frameworkReportingVariable = 'PROTOBASE_FRAMEWORK_SENTRY_DSN'

/** `true` sends the framework's errors to the app's DSN as well, while `PROTOBASE_FRAMEWORK_SENTRY_DSN` takes them. */
export const frameworkErrorsToAppVariable = 'PROTOBASE_SENTRY_FRAMEWORK_ERRORS'

/** Where the framework's errors go: `dsn`, and the app's DSN too with `toApp`. */
export type FrameworkReportingSettings = { dsn: string; toApp: boolean }

/**
 * The framework's own DSN, when `PROTOBASE_FRAMEWORK_SENTRY_DSN` sets one; without it, the app's DSN takes every error.
 * A DSN that is not one, or a `PROTOBASE_SENTRY_FRAMEWORK_ERRORS` other than true or false, stops the server at startup.
 */
export const frameworkReportingSettings = (env: Record<string, string | undefined>): FrameworkReportingSettings | undefined => {
  const toApp = env[frameworkErrorsToAppVariable]
  if (toApp && toApp !== 'true' && toApp !== 'false') throw new Error(`${frameworkErrorsToAppVariable} must be true or false, not "${toApp}"`)
  const dsn = env[frameworkReportingVariable]?.trim()
  if (!dsn) return undefined
  checkDsn(dsn, frameworkReportingVariable)
  return { dsn, toApp: toApp === 'true' }
}
