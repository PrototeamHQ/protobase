import { sql } from 'kysely'
import type { PgBoss } from 'pg-boss'
import type { Db } from '@protobase/query'
import { jobsDatabase } from './database'
import type { JobDefinition } from './job-types'
import { isRun, nextRun, runId, scheduleKey, startedRun } from './schedule'
import { jobsSchema } from './schema'
import { storedSchedules } from './stored-schedules'

const job = sql.id(jobsSchema, 'job')

/**
 * The recurring jobs' runs: enqueued ahead, one per time, on the schedules the database holds. `version` is this app's
 * version, its bundle's build time in ms: while several versions serve one database, the newest one's schedules hold.
 */
export const createSchedules = (boss: PgBoss, db: Db, now: () => Date, version: () => number) => {
  const stored = storedSchedules(db)

  // The run at `at`, unless a worker enqueued it already: its id is the same everywhere.
  const enqueueRun = (name: string, at: Date) =>
    boss.send(name, null as unknown as object, { id: runId(name, at), startAfter: at, singletonKey: scheduleKey, db: jobsDatabase(db) })

  /**
   * Stores the schedules of `definitions` where no newer version wrote or removed them, makes each of its jobs' waiting
   * runs match the schedule that holds and enqueues that schedule's next run, and only then removes the schedules of
   * the jobs it does not schedule where no newer version stored them, with the runs of jobs no version schedules. A
   * run that is due stays, to run as soon as it can, and so does a retry, which waits for its retry time rather than
   * one of the schedule's. The jobs of a newer version this one does not know keep their schedules and runs.
   */
  const sync = async (definitions: JobDefinition[]) => {
    const appVersion = version()
    const scheduled = definitions.filter((definition) => definition.options.schedule !== undefined)
    for (const { name, options } of scheduled) {
      const holds = await stored.write(name, { cron: options.schedule!, timezone: options.timezone ?? 'UTC' }, appVersion)
      if (!holds) continue
      const waiting = await sql<{ id: string; start_after: Date }>`
        select id, start_after from ${job} where name = ${name} and singleton_key = ${scheduleKey} and state < 'active' and retry_count = 0`.execute(db)
      const stale = waiting.rows.filter((run) => !isRun(holds.cron, holds.timezone, new Date(run.start_after))).map((run) => run.id)
      if (stale.length > 0) await stored.dropRuns(name, stale, holds)
      await enqueueRun(name, nextRun(holds.cron, holds.timezone, now()))
    }
    await stored.removeOthers(scheduled.map(({ name }) => name), appVersion)
  }

  /**
   * As the first try of the run of job `name` due at `at` starts: whether it runs, by the schedule that holds, after
   * enqueueing the run after it. A retry is not checked again: its first try ran, and its time is its retry's.
   */
  const start = async (name: string, at: Date) => {
    const { runs, next } = startedRun(await stored.read(name), at, now())
    if (next) await enqueueRun(name, next)
    return runs
  }

  /**
   * As a retry of the run of job `name` starts: enqueues the schedule's next run from now, in case the first try failed
   * before it did. Its id is the one the first try enqueued, unless the retry runs past that time.
   */
  const follow = async (name: string) => {
    const holds = await stored.read(name)
    if (holds) await enqueueRun(name, nextRun(holds.cron, holds.timezone, now()))
  }

  return { sync, start, follow }
}
