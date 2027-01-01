import { sql } from 'kysely'
import { z } from 'zod'
import type { Db } from '@protobase/query'
import { encodeKey } from '@protobase/schema/internal'
import type { Deps } from '../deps'
import { jobsSchema } from '../jobs/schema'
import { badRequest, forbidden } from '../problem'
import { readRecord } from '../read-service'
import type { Entry } from '../registry'
import { writeTransaction } from '../transactions'
import type { Session } from '../types'
import { actAs } from './acting'
import { inSource, readRecordSync, syncedFor } from './record-sync'
import { logging } from './sync-log'
import { field, keyValue, lockSynced, type Synced } from './synced'
import { pushJobName } from './track-sql'

const settleBody = z.strictObject({ keep: z.record(z.string(), z.enum(['ours', 'theirs'])).default({}), ignore: z.array(z.string()).default([]) })

/** What one person chose for the changes of one record that wait for someone (`own`). */
type Choice = { key: string; by: string; own: ReturnType<typeof sql> }

const takeTheirs = async (trx: Db, synced: Synced, { key, by, own }: Choice, names: readonly string[]) => {
  const chosen = sql`"sync"."pending" p where ${own} and p."field" = any(${names})`
  const { rows: found } = await sql<{ field: string }>`select p."field" from ${chosen}`.execute(trx)
  if (found.length === 0) return
  const columns = found.map((one) => field(synced.entry, one.field).column)
  await sql`update ${synced.table} t set ${sql.join(columns.map((column) => sql`${sql.id(column)} = v.${sql.id(column)}`))}
    from (select jsonb_object_agg(f."col", coalesce(p."source_value", p."old_value")) as "row" from "sync"."pending" p join unnest(${found.map((one) => one.field)}::text[], ${columns}::text[]) as f("name", "col") on f."name" = p."field" where ${own}) g
      cross join lateral jsonb_populate_record(null::${synced.table}, g."row") v where t.${sql.id(synced.key)} = ${keyValue(synced, sql`${key}::text`)}`.execute(trx)
  await sql`with p as (delete from ${chosen} returning p.*) ${logging(synced, 'kept_theirs', sql`p`, { actor: sql`${by}` })}`.execute(trx)
}

const sendOurs = async (trx: Db, synced: Synced, { by, own }: Choice, names: readonly string[]) => {
  const chosen = sql`${own} and p."field" = any(${names})`
  await logging(synced, 'kept_ours', sql`"sync"."pending" p where ${chosen}`, { actor: sql`${by}` }).execute(trx)
  await sql`update "sync"."pending" p set "state" = 'waiting', "old_value" = coalesce("source_value", "old_value"), "source_value" = null, "source_by" = null, "source_at" = null, "refusal" = null, "error" = null,
      "opened_at" = null, "ignored_at" = null, "attempts" = 0, "next_at" = now(), "actor" = ${by} where ${chosen}`.execute(trx)
  await sql`select ${sql.id(jobsSchema)}.enqueue(${pushJobName}, jsonb_build_object('resource', ${synced.name}::text), null, ${synced.name})`.execute(trx)
}

/**
 * Settles the changes of a record that wait for a person: `ours` is sent again over what the source has now, as whoever
 * chose it, and `theirs` puts the source's value back here. `ignore` hides that from whoever made the change, and settles
 * nothing. It takes the right to change the fields.
 */
export const settleRecord = async (deps: Deps, entry: Entry, session: Session, key: (string | number)[], body: unknown) => {
  const synced = syncedFor(deps, entry)
  const given = settleBody.safeParse(body)
  if (!given.success) throw badRequest('invalid-body', 'Send { "keep": { "<field>": "ours" or "theirs" } } or { "ignore": ["<field>"] }')
  const { keep, ignore } = given.data
  const { permissions } = await readRecord(deps, entry, session, key)
  if ([...Object.keys(keep), ...ignore].some((name) => permissions.fields[name] !== 'edit')) throw forbidden('forbidden-fields', 'You may not change these fields')
  const chosen = (side: 'ours' | 'theirs') => Object.keys(keep).filter((name) => keep[name] === side)
  const [ours, theirs] = [chosen('ours'), chosen('theirs')]
  if (theirs.length > 0 && !(await inSource(deps, synced, key))) throw badRequest('not-in-source', 'The source does not have this record yet, so it has no values to take')
  const choice = { key: encodeKey(key), by: String(session.user.id), own: sql`p."resource" = ${synced.name} and p."key" = ${encodeKey(key)} and p."state" in ('conflict', 'failed')` }
  await writeTransaction(deps.db, deps.statementTimeoutMs, async (trx) => {
    await lockSynced(trx, synced)
    // The record before its changes, as a save takes them.
    await sql`select 1 from ${synced.table} t where t.${sql.id(synced.key)} = ${keyValue(synced, sql`${choice.key}::text`)} for update`.execute(trx)
    await actAs(trx, synced, deps.history!.schema, choice.by)
    if (ignore.length > 0) await sql`with p as (update "sync"."pending" p set "ignored_at" = now() where ${choice.own} and p."actor" = ${choice.by} and p."field" = any(${ignore}) returning p.*) ${logging(synced, 'ignored', sql`p`)}`.execute(trx)
    if (theirs.length > 0) await takeTheirs(trx, synced, choice, theirs)
    if (ours.length > 0) await sendOurs(trx, synced, choice, ours)
  })
  return readRecordSync(deps, entry, session, key)
}
