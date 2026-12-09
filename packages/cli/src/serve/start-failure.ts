import { AppError, errorOrigin, type IsAppFile } from '@protobase/server'
import { errorMessage } from '../error-message'

/** The exit code of a command the app made fail, sysexits' EX_CONFIG: any other is Protobase's or the host's. */
export const appExitCode = 78

/**
 * The exit code and the text of a command that failed with `error`: 78 when it is the app's (`errorOrigin`, its code
 * in `isAppFile`), 1 otherwise. An `AppError` says what to fix in its message alone; any other error adds its stack.
 */
export const startFailure = (error: unknown, isAppFile: IsAppFile | undefined) => {
  if (error instanceof AppError) return { code: appExitCode, text: `error: ${error.message}\n` }
  if (!(error instanceof Error)) return { code: 1, text: `error: ${String(error)}\n` }
  const code = isAppFile && errorOrigin(error, isAppFile) === 'app' ? appExitCode : 1
  return { code, text: `error: ${errorMessage(error)}\n${error.stack ?? ''}\n` }
}
