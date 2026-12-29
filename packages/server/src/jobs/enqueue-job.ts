import type { Db } from '@protobase/query'
import { currentJobs } from './current'
import type { EnqueueOptions } from './job-types'

/**
 * Enqueues the job named `name`, which the config declares, in `db`'s own transaction when it is one, and returns its
 * id: what a write hook calls, so the job commits with the write or not at all. `EnqueueJob<typeof config>` types it
 * with the config's job names and arguments.
 */
export const enqueueJob = (db: Db, name: string, payload?: Record<string, unknown>, options?: EnqueueOptions): Promise<string> => {
  const runtime = currentJobs()
  const definition = runtime.definition(name)
  if (!definition) throw new Error(`There is no job "${name}": declare it in protobase.config.ts's jobs`)
  return runtime.enqueue(definition, db, payload, options)
}
