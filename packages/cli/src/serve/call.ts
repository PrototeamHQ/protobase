import type { Readable } from 'node:stream'
import { json } from 'node:stream/consumers'
import type { z } from 'zod'
import type { OperationError } from '../operations'
import type { LoadUserCommandConfig } from '../users/command-auth'
import { withLogsOnStderr } from '../users/command-output'
import { createBundleUser, usersCreateInput } from './create-user'

const invalidInput: OperationError = { code: 'invalid_input', error: 'Expected one JSON object matching the operation input' }

// Validate before importing the bundle or opening a database connection.
const operation = <Input, Answer>(schema: z.ZodType<Input>, run: (load: LoadUserCommandConfig, input: Input) => Promise<Answer>) =>
  async (load: LoadUserCommandConfig, value: unknown) => {
    const input = schema.safeParse(value)
    return input.success ? run(load, input.data) : invalidInput
  }

const operations = {
  'users.create': operation(usersCreateInput, createBundleUser),
}

type Operation = keyof typeof operations
type Answer = Awaited<ReturnType<(typeof operations)[Operation]>> | OperationError

/** Never echo malformed JSON or a thrown value that could contain a supplied password. */
export const callOperation = async (name: string, stdin: Readable, load: LoadUserCommandConfig): Promise<Answer> => {
  if (!Object.hasOwn(operations, name)) return { code: 'unknown_operation', error: 'Unknown operation' }
  let input: unknown
  try {
    input = await json(stdin)
  } catch {
    return invalidInput
  }
  try {
    return await withLogsOnStderr(() => operations[name as Operation](load, input))
  } catch {
    return { code: 'operation_failed', error: 'The operation failed' }
  }
}
