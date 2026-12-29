import { errorMessage } from '../error-message'

export class ModuleTargetError extends Error {
  constructor(readonly module: string, cause: unknown) {
    super(cause instanceof Error ? errorMessage(cause) : String(cause), { cause })
  }
}

export class ModuleAdditionError extends AggregateError {}

/** Preserve the original structured error when only one check failed. */
export const additionError = (errors: unknown[]) => {
  if (errors.length === 1) return errors[0]
  const parts = errors.flatMap((error) => error instanceof ModuleAdditionError ? error.errors : [error])
  return new ModuleAdditionError(parts, `Cannot add modules:\n${parts.map((error) => `  ${error instanceof Error ? errorMessage(error) : String(error)}`).join('\n')}`)
}
