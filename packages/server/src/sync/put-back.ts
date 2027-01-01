import { sql, type RawBuilder } from 'kysely'
import type { Db } from '@protobase/query'
import type { SyncRefused } from '@protobase/schema/internal'
import type { OwnCodeError } from './own-code'
import { refusalOf, refusedFields } from './refusal'
import type { SourceError } from './source-error'
import { logging } from './sync-log'
import type { Synced } from './synced'

/** How often a change is tried that the source fails on each time, though its polls work. */
const maxAttempts = 5

/**
 * Has changes wait to be tried again or, once they were often enough, for a person. A try is counted when it starts:
 * `counts` is -1 for one that was none after all, and 1 for one that failed before it started. `apart`: whether each try
 * waits longer than the one before, for what no poll lets go. `spentAs`: what it is to a person then.
 */
export const tryAgain = (trx: Db, synced: Synced, chosen: RawBuilder<unknown>, reason: string, { counts = 0, apart = false, spentAs = 'failing' }: { counts?: -1 | 0 | 1; apart?: boolean; spentAs?: SyncRefused } = {}) => {
  const spent = sql`p."attempts" + ${counts}::int >= ${maxAttempts} and ${counts >= 0}::boolean`
  return sql`with p as (update "sync"."pending" p set "state" = case when ${spent} then 'failed' else 'waiting' end, "sent_value" = null, "error" = ${reason}, "refusal" = case when ${spent} then ${spentAs} end,
      "opened_at" = case when ${spent} then now() end, "ignored_at" = null, "attempts" = greatest(p."attempts" + ${counts}::int, 0), "next_at" = now() + ${apart ? 1 : 0}::int * 2 ^ least(p."attempts", 12) * interval '1 second'
      where p."resource" = ${synced.name} and ${chosen} returning p.*)
    ${logging(synced, sql`case when p."state" = 'failed' then 'refused' else 'held' end`, sql`p`, { refusal: sql`p."refusal"`, reason: sql`p."error"` })}`.execute(trx)
}

/** The changes of these fields of a record that are on their way. */
export const onTheWay = (key: string, fields: readonly string[]) => sql`p."key" = ${key} and p."state" = 'sending' and p."field" = any(${fields})`

const refuse = async (trx: Db, synced: Synced, key: string, refused: Readonly<Record<string, string>>, refusal: SyncRefused) => {
  const chosen = sql`"sync"."pending" p join jsonb_each_text(${JSON.stringify(refused)}::jsonb) as v("name", "why") on v."name" = p."field" where p."resource" = ${synced.name} and p."key" = ${key} and p."state" = 'sending'`
  await logging(synced, 'refused', chosen, { refusal: sql`${refusal}`, reason: sql`v."why"` }).execute(trx)
  // A value typed while the refused one was on its way is a new change, which nobody refused.
  await sql`update "sync"."pending" p set "state" = case when v."typed" then 'waiting' else 'failed' end, "sent_value" = null, "refusal" = case when not v."typed" then ${refusal} end, "error" = case when not v."typed" then v."why" end,
      "opened_at" = case when not v."typed" then now() end, "ignored_at" = null, "attempts" = case when v."typed" then 0 else p."attempts" end, "next_at" = now()
    from (select p."field", v."why", p."new_value" is distinct from p."sent_value" as "typed" from ${chosen}) v where p."resource" = ${synced.name} and p."key" = ${key} and p."field" = v."field"`.execute(trx)
  // The source made nothing of it, so what came in meanwhile is another record.
  await sql`update "sync"."creations" set "brought" = '{}' where "resource" = ${synced.name} and "key" = ${key}`.execute(trx)
}

/**
 * Puts back the changes of a record that were `sent` and not taken: to be tried again, or, those the source refused, for
 * their author. A refusal that names fields is about those alone, and the others go out again without them.
 */
export const putBack = async (db: Db, synced: Synced, key: string, sent: Readonly<Record<string, unknown>>, error: SourceError) => {
  // Another person's change came first, which the next try reads.
  const overtaken = error.status === 409 || error.status === 412
  const refused = error.kind === 'refused' && !overtaken ? refusedFields(synced, sent, error) : {}
  const names = Object.keys(refused)
  await db.transaction().execute(async (trx) => {
    if (names.length > 0) await refuse(trx, synced, key, refused, refusalOf(error))
    // One that asks to wait, or that refused another field, has not tried these.
    await tryAgain(trx, synced, onTheWay(key, Object.keys(sent)), error.message, { counts: error.kind === 'wait' || names.length > 0 ? -1 : 0, apart: overtaken })
  })
}

/**
 * Puts a change the app's own code fails on before a person, as it would on every try. Where that is about one field, the
 * others of the record go out again without it.
 */
export const setAside = (db: Db, synced: Synced, key: string, sent: Readonly<Record<string, unknown>>, { field, message }: OwnCodeError) =>
  db.transaction().execute(async (trx) => {
    const names = Object.keys(sent)
    await refuse(trx, synced, key, Object.fromEntries((field === undefined ? names : [field]).map((name) => [name, message])), 'invalid')
    await tryAgain(trx, synced, onTheWay(key, names), message, { counts: -1 })
  })
