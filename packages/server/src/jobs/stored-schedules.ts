import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { scheduleKey, type StoredSchedule } from './schedule'
import { jobsSchema } from './schema'

const table = sql.id(jobsSchema, 'schedule')
const job = sql.id(jobsSchema, 'job')

/**
 * The recurring jobs' schedules in pg-boss's `schedule` table, which pg-boss itself never reads here (its scheduler is
 * off), under `scheduleKey`. Each row carries the version of the app that wrote it, its bundle's build time in ms, in
 * `options.version`: an app only writes or drops a row no newer than its own version, so while several versions serve,
 * the newest one's schedule holds.
 */
export const storedSchedules = (db: Db) => {
  /** Writes `name`'s schedule, unless a newer version wrote it, and returns the one that holds, if any. */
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
    const found = await sql<StoredSchedule>`select cron, timezone from ${table} where name = ${name} and key = ${scheduleKey}`.execute(db)
    return found.rows[0]
  }

  /**
   * Drops the schedules of jobs other than `scheduled` that no newer version wrote, as this version has no schedule for
   * them, then the waiting runs of jobs no version schedules any more.
   */
  const dropOthers = async (scheduled: string[], appVersion: number) => {
    await sql`delete from ${table} where key = ${scheduleKey} and not (name = any(${scheduled}::text[])) and (options->>'version')::bigint <= ${appVersion}::bigint`.execute(db)
    await sql`
      delete from ${job} where singleton_key = ${scheduleKey} and state < 'active'
        and not exists (select from ${table} where ${table}.name = ${job}.name and ${table}.key = ${scheduleKey})`.execute(db)
  }

  return { write, read, dropOthers }
}
