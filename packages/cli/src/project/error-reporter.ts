import { errorReleaseVariable, errorReportingSettings, frameworkReportingSettings, routedReporter, startErrorReporting, type IsAppFile } from '@protobase/server'
import type { MergedConfig } from '../config/merge-config'

/**
 * The project's error reporter, when its `errorReporting` or `PROTOBASE_SENTRY_DSN` sets a DSN for the app, or
 * `PROTOBASE_FRAMEWORK_SENTRY_DSN` one for the framework: each error goes by whose it is (`routedReporter`), an
 * error thrown in `isAppFile` being the app's.
 */
export const projectErrorReporter = async (config: Pick<MergedConfig, 'errorReporting'>, env: Record<string, string | undefined>, isAppFile: IsAppFile) => {
  const app = errorReportingSettings(config.errorReporting, env)
  const framework = frameworkReportingSettings(env)
  const environment = config.errorReporting ? config.errorReporting.environment?.trim() : undefined
  // The framework's errors name the same deployment, but not the app's own tags
  const release = app?.release ?? env[errorReleaseVariable]?.trim()
  return routedReporter({
    ...(app && { app: await startErrorReporting(app) }),
    ...(framework && { framework: await startErrorReporting({ dsn: framework.dsn, ...(environment && { environment }), ...(release && { release }) }), frameworkToApp: framework.toApp }),
    isAppFile,
  })
}
