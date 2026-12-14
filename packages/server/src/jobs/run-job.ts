import type { JobResult, JobWithMetadata } from 'pg-boss'
import type { Organization, ScopedDb } from '@protobase/query'
import type { FieldDecrypter } from '../encryption/decrypt-field-types'
import type { Mailer } from '../mail/smtp-mailer'
import type { SendNotification } from '../notifications/send-input'
import { isStatementTimeout, statementTimeoutDetail } from '../statement-timeout'
import { readJobData } from './job-data'
import type { JobDefinition } from './job-types'
import { noDocuments, type FunctionDocuments } from '../documents/function-documents'
import type { Session } from '../types'
import { refusesWrites } from './writes-refused'

/** Thrown from a job's `run`, it fails the job now: the attempts it has left are not used. */
export class FatalJobError extends Error {
  override name = 'FatalJobError'
}

/** The payload as the job's `payload` schema returns it, or why it does not pass. */
export const validatePayload = async (definition: JobDefinition, payload: unknown): Promise<{ value: unknown } | { invalid: string }> => {
  const schema = definition.options.payload
  if (!schema) return { value: payload }
  const result = await schema['~standard'].validate(payload)
  if (!result.issues) return { value: result.value }
  const issues = result.issues.map((issue) => {
    const field = (issue.path ?? []).map((part) => String(typeof part === 'object' ? part.key : part)).join('.')
    return field ? `${field}: ${issue.message}` : issue.message
  })
  return { invalid: `Job "${definition.name}" has an invalid payload: ${issues.join('; ')}` }
}

// A payload that does not pass the schema when the job runs fails it for good: a retry would not change it.
const checkPayload = async (definition: JobDefinition, payload: unknown) => {
  const checked = await validatePayload(definition, payload)
  if ('invalid' in checked) throw new FatalJobError(checked.invalid)
  return checked.value
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    }, { once: true })
  })

/** Runs `run` again every `waitMs` while the database is read-only, until the signal ends the try. */
export const throughWriteFreeze = async (run: () => Promise<void> | void, signal: AbortSignal, waitMs = 5_000) => {
  for (;;) {
    try {
      return await run()
    } catch (error) {
      if (!refusesWrites(error) || signal.aborted) throw error
      await pause(waitMs, signal)
    }
  }
}

/** What a failed try keeps as the job's output, which the admin app shows as its last error. */
const errorOutput = (error: unknown) =>
  error instanceof Error ? { name: error.name, message: error.message, ...(error.stack && { stack: error.stack }) } : { message: String(error) }

// A query the database stopped names the job and the limit its queries have.
const namedTimeout = (definition: JobDefinition, error: unknown) => {
  if (!isStatementTimeout(error)) return error
  return new Error(statementTimeoutDetail(`Job "${definition.name}"`, { kind: definition.options.longQueries ? 'long' : 'database' }), { cause: error })
}

/** What a job's context offers beside the database, when the app has it. */
export type JobServices = { mail?: Mailer; sendNotification?: SendNotification; decryptField?: FieldDecrypter; documents?: (session: Session) => FunctionDocuments }

// Started without the app's read, as by a test's own `startJobs`, the context still has one: it says what is missing.
const noDecrypter = (name: string) => async (): Promise<never> => {
  throw new Error(`Job "${name}" cannot decrypt fields: startJobs was not given the app's decryptField`)
}

/**
 * One try of one job, its `db` from `dbFor` in the organization it was enqueued in: completed when `run` returns, failed
 * (to be retried while attempts are left) when it throws, and failed for good on a `FatalJobError` or an invalid payload.
 */
export const runJob = async (definition: JobDefinition, job: JobWithMetadata<unknown>, dbFor: (organization: Organization) => ScopedDb, { mail, sendNotification, decryptField, documents = noDocuments }: JobServices = {}): Promise<JobResult> => {
  try {
    const stored = readJobData(job.data)
    const { organization } = stored
    const payload = await checkPayload(definition, stored.payload ?? undefined)
    const context = {
      db: dbFor(organization),
      job: { id: job.id, name: job.name, attempt: job.retryCount + 1, maxAttempts: job.retryLimit + 1, startedOn: job.startedOn },
      signal: job.signal,
      decryptField: decryptField ? decryptField({ job: definition.name }) : noDecrypter(definition.name),
      documents: documents({ user: { id: `job:${definition.name}`, roles: definition.options.roles ?? [] }, ...(organization !== undefined && { tenant: organization, organization: { id: organization } }) }),
      ...(mail && { mail }),
      ...(sendNotification && { sendNotification }),
    }
    await throughWriteFreeze(() => definition.options.run(payload, context), job.signal)
    return { id: job.id, status: 'completed' }
  } catch (error) {
    return { id: job.id, status: error instanceof FatalJobError ? 'deadletter' : 'failed', output: errorOutput(namedTimeout(definition, error)) }
  }
}
