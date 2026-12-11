import { PayloadTooLarge } from '../jobs/payload-size'
import { isStatementTimeout } from '../statement-timeout'

/** The try of a dispatch from which a statement timeout counts as recurring, as a database busy for a moment also stops statements. */
export const timeoutRecursFrom = 3

/**
 * Whether an error of a dispatch's try `attempt` comes back on every try of the same changes: a value over one of the
 * database's size limits (SQLSTATE class 54), a job over its payload limit, or, from try `timeoutRecursFrom`, a
 * statement stopped at its timeout.
 */
export const recurs = (error: unknown, attempt: number) => {
  if (error instanceof PayloadTooLarge) return true
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string' && code.startsWith('54')) return true
  return isStatementTimeout(error) && attempt >= timeoutRecursFrom
}
