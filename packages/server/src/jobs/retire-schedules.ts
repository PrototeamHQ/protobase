import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { jobsSchema } from './schema'
import { storedSchedules } from './stored-schedules'

/**
 * For an app version with no jobs, which starts no jobs runtime: removes the schedules no newer version stored, as
 * `startJobs` does for the jobs a version does not schedule, so the versions still serving stop running them.
 * `builtAt` is the version, the bundle's build time in ms, default now. A database without the jobs schema has none.
 */
export const retireSchedules = async (db: Db, builtAt = Date.now()) => {
  const found = await sql<{ found: boolean }>`select to_regclass(${`${jobsSchema}.schedule`}) is not null as found`.execute(db)
  if (!found.rows[0]!.found) return
  await storedSchedules(db).removeOthers([], builtAt)
}
