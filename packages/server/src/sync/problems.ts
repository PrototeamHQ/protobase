import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { logEvents } from './sync-log'
import type { Synced } from './synced'
import type { Problem } from './write-rows'

/**
 * Keeps which of the rows `keys` could not be taken, in place of what was kept of them before. One that still cannot
 * be keeps since when, and is logged again only when the reason is another.
 */
export const keepProblems = async (trx: Db, { name, sync }: Synced, keys: readonly string[], problems: readonly Problem[]) => {
  // A row a page lists twice is kept once.
  const byKey = new Map(problems.map((one) => [one.remote_key, one]))
  await sql`delete from "sync"."problems" where "resource" = ${name} and "remote_key" = any(${keys}) and not "remote_key" = any(${[...byKey.keys()]})`.execute(trx)
  if (byKey.size === 0) return
  const { rows: news } = await sql<Problem>`insert into "sync"."problems" as p ("resource", "remote_key", "problem")
    select ${name}, v.* from jsonb_to_recordset(${JSON.stringify([...byKey.values()])}::jsonb) as v("remote_key" text, "problem" text)
    on conflict ("resource", "remote_key") do update set "problem" = excluded."problem" where p."problem" <> excluded."problem"
    returning "remote_key", "problem"`.execute(trx)
  await logEvents(trx, sync.source.name, 'not_taken', news.map(({ remote_key, problem }) => ({ resource: name, remote_key, reason: problem })))
}

/**
 * Drops the problems of rows the source does not list any more, which no read brings again, once everything was read
 * again. `deleted` are the records that read deleted, whose problems say why they could not be.
 */
export const dropUnlisted = (trx: Db, { name }: Synced, deleted: readonly string[]) =>
  sql`delete from "sync"."problems" p where p."resource" = ${name} and not p."remote_key" = any(${deleted})
    and not exists (select 1 from "sync"."seen" s where s."resource" = p."resource" and s."remote_key" = p."remote_key")`.execute(trx)
