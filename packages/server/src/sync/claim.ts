import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { parseExactJson } from '@protobase/schema/internal'
import { logging } from './sync-log'
import { field, keyValue, lockSynced, type Synced } from './synced'

/** Records one round sends, a request each. */
const batch = 50

/** A record with changes to send, and who made the oldest; one made here that the source has not got yet has no `remote_key`. */
export type Due = { key: string; remote_key: string | null; actor: string | null }

/**
 * What is sent of a record: its `changes`, by field, whose they are, the transaction that made the last of them, and, for
 * one to make there, its `id` and what `else` it holds.
 */
export type Claimed = { changes: Record<string, unknown>; actor: string | null; transaction: string; create?: { id: string; else: Record<string, unknown> } }

type Value = { field: string; value: string }
const byField = (rows: readonly Value[]) => Object.fromEntries(rows.map((row) => [row.field, parseExactJson(row.value)]))

const waiting = ({ pushed }: Synced) => sql`p."state" = 'waiting' and p."next_at" <= now() and p."field" = any(${pushed})`

/** The records with changes to send, those tried least first. One that is being sent waits its turn, so it is made once and its changes arrive in order. */
export const dueRecords = async (db: Db, synced: Synced) =>
  (await sql<Due>`select p."key", t.${sql.id(synced.remote)}::text as remote_key, (array_agg(p."actor" order by p."changed_at", p."id"))[1] as actor from "sync"."pending" p join ${synced.table} t on t.${sql.id(synced.key)} = ${keyValue(synced, sql`p."key"`)}
    where p."resource" = ${synced.name} and ${waiting(synced)} and not exists (select 1 from "sync"."pending" s where s."resource" = p."resource" and s."key" = p."key" and s."state" = 'sending')
    group by 1, 2 order by min(p."attempts"), min(p."changed_at") limit ${batch}`.execute(db)).rows

// The rest of a record to make, so one from before its resource sent anything is made whole. A field that waits for a person is left out.
const elseOf = async (trx: Db, synced: Synced, key: string) => {
  const columns = synced.pushed.map((name) => field(synced.entry, name).column)
  const { rows } = await sql<Value>`select f."name" as field, (r."row" -> f."col")::text as value
    from (select to_jsonb(t) as "row" from ${synced.table} t where t.${sql.id(synced.key)} = ${keyValue(synced, sql`${key}::text`)}) r cross join unnest(${synced.pushed}::text[], ${columns}::text[]) as f("name", "col")
    where r."row" -> f."col" <> 'null' and not exists (select 1 from "sync"."pending" p where p."resource" = ${synced.name} and p."key" = ${key} and p."field" = f."name")`.execute(trx)
  return byField(rows)
}

/**
 * Takes the waiting changes of a record for sending; undefined when another job did. Where the source knows our users,
 * those of one person, and the others' in the next request, but a record to make goes whole, with the same id on each try.
 */
export const claim = (db: Db, synced: Synced, { key, remote_key, actor }: Due) =>
  db.transaction().execute(async (trx): Promise<Claimed | undefined> => {
    await lockSynced(trx, synced)
    const one = synced.sync.source.users !== undefined && remote_key !== null
    const { rows } = await sql<Value & { transaction: string }>`with p as (update "sync"."pending" p set "state" = 'sending', "sent_value" = "new_value", "claimed_at" = now(), "attempts" = "attempts" + 1
        where p."resource" = ${synced.name} and p."key" = ${key} and ${waiting(synced)} ${one ? sql`and p."actor" is not distinct from ${actor}` : sql``}
          and not exists (select 1 from "sync"."pending" s where s."resource" = p."resource" and s."key" = p."key" and s."state" = 'sending') returning p.*),
      logged as (${logging(synced, 'sent', sql`p`)}) select "field", "new_value"::text as value, "transaction"::text as transaction from p order by "changed_at", "id"`.execute(trx)
    if (rows.length === 0) return undefined
    const claimed = { changes: byField(rows), actor, transaction: rows.at(-1)!.transaction }
    if (remote_key !== null) return claimed
    const { rows: [creation] } = await sql<{ id: string }>`insert into "sync"."creations" as c ("resource", "key") values (${synced.name}, ${key}) on conflict ("resource", "key") do update set "key" = excluded."key" returning "id"`.execute(trx)
    return { ...claimed, create: { id: creation!.id, else: await elseOf(trx, synced, key) } }
  })
