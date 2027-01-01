import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { actAs } from './acting'
import { onTheWay } from './put-back'
import { SourceError } from './source-error'
import { sourceKeys } from './source-keys'
import { answered } from './source-state'
import { logging } from './sync-log'
import { keysOf, keyValue, type Synced } from './synced'
import { markSeen } from './take-rows'

/** The changes a source took: whose and which `fields`, and the `created` id of a record it made. */
type Taken = { key: string; fields: readonly string[]; created?: string }

// Gives the record its id in the source. A poll may have brought the same one in while it was made, which goes. Any other
// record that has the id was here before, so the source made none: neither is touched, and it answers false.
const giveId = async (trx: Db, synced: Synced, changes: string, key: string, given: string) => {
  const { keys, problems: [unfit] } = await sourceKeys(trx, synced, [given])
  if (unfit) throw new SourceError('refused', `The id of the new record cannot be kept here: ${unfit.problem}`)
  const created = keys.get(given)!
  const [table, own, remote] = [synced.table, sql.id(synced.key), sql.id(synced.remote)]
  await actAs(trx, synced, changes)
  const { rows: [other] } = await sql<{ key: string; brought: boolean }>`select t.${own}::text as key, exists (select 1 from "sync"."creations" c where c."resource" = ${synced.name} and c."key" = ${key} and ${created} = any(c."brought")) as brought
    from ${table} t where t.${remote} in ${keysOf(synced, [created])} and t.${own}::text <> ${key}`.execute(trx)
  if (other && !other.brought) return false
  if (other) await sql`delete from ${table} t where t.${own} = ${keyValue(synced, sql`${other.key}::text`)}`.execute(trx)
  await sql`update ${table} t set ${remote} = ${keysOf(synced, [created])} where t.${own} = ${keyValue(synced, sql`${key}::text`)}`.execute(trx)
  await sql`delete from "sync"."creations" where "resource" = ${synced.name} and "key" = ${key}`.execute(trx)
  await markSeen(trx, synced, [created])
  return true
}

/**
 * Keeps that the source took changes. They stay, as `confirmed`, until a poll shows them, so an answer from before is not
 * taken for news. Answers false when the record it made is another one here.
 */
export const confirm = async (trx: Db, synced: Synced, changes: string, { key, fields, created }: Taken) => {
  if (created !== undefined && !(await giveId(trx, synced, changes, key, created))) return false
  const taken = sql`p."resource" = ${synced.name} and ${onTheWay(key, fields)}`
  await logging(synced, 'accepted', sql`"sync"."pending" p where ${taken}`).execute(trx)
  // A value typed while this one was on its way waits its turn, made from the one the source has now.
  await sql`update "sync"."pending" p set "state" = case when p."new_value" = p."sent_value" then 'confirmed' else 'waiting' end,
      "old_value" = case when p."new_value" = p."sent_value" then p."old_value" else p."sent_value" end, "confirmed_at" = clock_timestamp(), "sent_value" = null, "attempts" = 0, "error" = null, "next_at" = now()
    where ${taken}`.execute(trx)
  await answered(trx, synced.sync.source.name)
  return true
}
