import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { jobsSchema } from './schema'

/** One job to enqueue: its payload, pg-boss's send options, and an ordered job's group. */
export type NewQueueJob = { payload: unknown; startAfter?: Date | number; priority?: number; key?: string; group?: string }

const asJson = (value: unknown) => (value === undefined || value === null ? null : JSON.stringify(value))

const makeQueue = (target: Db, name: string, queue: object) => sql`select ${sql.id(jobsSchema, 'create_queue')}(${name}, ${JSON.stringify(queue)}::jsonb)`.execute(target)

const runAt = (startAfter: Date | number | undefined) => (startAfter instanceof Date ? startAfter : null)
const delay = (startAfter: Date | number | undefined) => (typeof startAfter === 'number' ? startAfter : null)

/**
 * Enqueues jobs of a queue this process found missing at start, on the caller's connection alone: it makes the queue
 * with the job's settings, unless another process made it meanwhile, then inserts each job as `jobs.enqueue` does, so
 * the caller's rollback leaves neither. pg-boss would read a new queue on a connection of its own, which a caller
 * holding the pool's last one waits for in vain.
 */
export const enqueueInNewQueue = async (target: Db, name: string, queue: object, jobs: readonly NewQueueJob[], organization: unknown) => {
  await makeQueue(target, name, queue)
  const { rows } = await sql<{ id: string | null }>`select ${sql.id(jobsSchema, 'enqueue')}(${name}, j.payload, coalesce(j.run_at, ${sql.id(jobsSchema, 'job_now')}() + j.delay * interval '1 second'), j.key, j.group_key, j.priority, ${asJson(organization)}::jsonb) as id
    from unnest(${jobs.map((job) => asJson(job.payload))}::jsonb[], ${jobs.map((job) => runAt(job.startAfter))}::timestamptz[], ${jobs.map((job) => delay(job.startAfter))}::float8[],
      ${jobs.map((job) => job.key ?? null)}::text[], ${jobs.map((job) => job.group ?? null)}::text[], ${jobs.map((job) => job.priority ?? 0)}::integer[])
      with ordinality as j(payload, run_at, delay, key, group_key, priority, place)
    order by j.place`.execute(target)
  return rows.map((row) => {
    if (!row.id) throw new Error(`Job "${name}" was not enqueued`)
    return row.id
  })
}

/**
 * A replace into a queue this process found missing at start, on the caller's connection as `enqueueInNewQueue`: the
 * newest waiting job of the key takes the payload (`data`, as the runtime stores it), and the priority and start given,
 * as pg-boss's upsert does; without one it enqueues a new job.
 */
export const replaceInNewQueue = async (target: Db, name: string, queue: object, job: NewQueueJob & { key: string; data: unknown }, organization: unknown) => {
  await makeQueue(target, name, queue)
  const table = sql.id(jobsSchema, 'job')
  const start = sql`coalesce(${runAt(job.startAfter)}::timestamptz, ${sql.id(jobsSchema, 'job_now')}() + ${delay(job.startAfter)}::float8 * interval '1 second', start_after)`
  const { rows } = await sql<{ id: string }>`update ${table} set data = ${asJson(job.data)}::jsonb, priority = coalesce(${job.priority ?? null}::integer, priority),
      keep_until = ${start} + (keep_until - start_after), start_after = ${start}
    where id = (select id from ${table} where name = ${name} and singleton_key = ${job.key} and state < 'active' order by created_on desc limit 1)
    returning id`.execute(target)
  if (rows[0]) return rows[0].id
  return (await enqueueInNewQueue(target, name, queue, [job], organization))[0]!
}
