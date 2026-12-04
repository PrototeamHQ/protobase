import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { scheduleKey, type StoredSchedule } from './schedule'
import { jobsSchema } from './schema'

const table = sql.id(jobsSchema, 'schedule')
const job = sql.id(jobsSchema, 'job')

// The row of a schedule some version holds: not one a version removed.
const live = sql`not coalesce((options->>'removed')::boolean, false)`

/**
 * The recurring jobs' schedules in pg-boss's `schedule` table, which pg-boss itself never reads here (its scheduler is
 * off), under `scheduleKey`. Each row carries the version of the app that wrote it, its bundle's build time in ms, in
 * `options.version`: an app only writes or removes a row no newer than its own version, so while several versions
 * serve, the newest one's schedule holds. A removed schedule stays as a row marked `removed`, with the remover's
 * version, so an older version that still has the job cannot bring it back; a newer one can.
 */
export const storedSchedules = (db: Db) => {
  /** Writes `name`'s schedule, unless a newer version wrote or removed it, and returns the one that holds, if any. */
  const write = async (name: string, schedule: StoredSchedule, appVersion: number) => {
    await sql`
      insert into ${table} (name, key, cron, timezone, options)
      values (${name}, ${scheduleKey}, ${schedule.cron}, ${schedule.timezone}, jsonb_build_object('version', ${appVersion}::bigint))
      on conflict (name, key) do update set cron = excluded.cron, timezone = excluded.timezone, options = excluded.options, updated_on = now()
      where (${table}.options->>'version')::bigint <= ${appVersion}::bigint`.execute(db)
    return read(name)
  }

  /** The schedule of job `name` that holds, or none when no version schedules it. */
  const read = async (name: string): Promise<StoredSchedule | undefined> => {
    const found = await sql<StoredSchedule>`select cron, timezone from ${table} where name = ${name} and key = ${scheduleKey} and ${live}`.execute(db)
    return found.rows[0]
  }

  /**
   * Deletes the waiting runs `ids` of job `name`, only while `held` still holds: the row is locked for the statement,
   * so a version that writes another schedule meanwhile either comes first, and nothing is deleted, or waits for it.
   * A run that another version started or retries meanwhile stays, as it is no longer a waiting first try.
   */
  const dropRuns = async (name: string, ids: string[], held: StoredSchedule) => {
    await sql`
      delete from ${job} where name = ${name} and id = any(${ids}::uuid[]) and state < 'active' and retry_count = 0 and exists (
        select from ${table} where name = ${name} and key = ${scheduleKey} and cron = ${held.cron} and timezone = ${held.timezone} and ${live} for share)`.execute(db)
  }

  /**
   * Removes the schedules of jobs other than `scheduled` that no newer version wrote, as this version has no schedule
   * for them, then deletes the waiting runs of jobs no version schedules any more. Both hold the schedules against
   * every write: a version that writes a schedule meanwhile either comes first, and its runs stay, or waits, and then
   * enqueues its next run again.
   */
  const removeOthers = async (scheduled: string[], appVersion: number) => {
    await db.transaction().execute(async (trx) => {
      await sql`lock table ${table} in share row exclusive mode`.execute(trx)
      await sql`
        update ${table} set options = jsonb_build_object('version', ${appVersion}::bigint, 'removed', true), updated_on = now()
        where key = ${scheduleKey} and not (name = any(${scheduled}::text[])) and (options->>'version')::bigint <= ${appVersion}::bigint`.execute(trx)
      await sql`
        delete from ${job} where singleton_key = ${scheduleKey} and state < 'active'
          and not exists (select from ${table} where ${table}.name = ${job}.name and ${table}.key = ${scheduleKey} and ${live})`.execute(trx)
    })
  }

  return { write, read, dropRuns, removeOthers }
}
