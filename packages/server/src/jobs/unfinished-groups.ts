import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { jobsSchema } from './schema'

/**
 * Of `groups`, those of the ordered job `name` with a job that has yet to succeed: waiting, running, retrying or failed,
 * which holds back whatever joins the group after it. pg-boss keeps an ordered job's group as its `singleton_key`.
 */
export const unfinishedGroups = async (db: Db, name: string, groups: readonly string[]) => {
  if (groups.length === 0) return new Set<string>()
  const { rows } = await sql<{ group: string }>`select distinct singleton_key as "group" from ${sql.id(jobsSchema, 'job')}
    where name = ${name} and state in ('created', 'retry', 'active', 'failed') and singleton_key = any(${[...new Set(groups)]}::text[])`.execute(db)
  return new Set(rows.map((row) => row.group))
}
