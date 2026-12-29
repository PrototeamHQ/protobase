import { errorMessage } from '../error-message'

/** Preserve the original structured error when only one check failed. */
export const additionError = (errors: unknown[]) => {
  if (errors.length === 1) return errors[0]
  return new AggregateError(errors, `Cannot add modules:\n${errors.map((error) => `  ${error instanceof Error ? errorMessage(error) : String(error)}`).join('\n')}`)
}
