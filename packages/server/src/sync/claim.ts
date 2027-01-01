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
 * What is sent of a record: its `changes`, by field and oldest first, whose they are, the transaction that made each, and its
 * id in the source or, for one to make there, the id it is sent with (`createAs`).
 */
export type Claimed = { changes: Record<string, unknown>; actor: string | null; transactions: Record<string, string> } & ({ remote_key: string } | { createAs: string })

type Value = { field: string; value: string }
const byField = (rows: readonly Value[]) => Object.fromEntries(rows.map((row) => [row.field, parseExactJson(row.value)]))

const unsent = ({ pushed }: Synced) => sql`p."state" = 'waiting' and p."field" = any(${pushed})`
const waiting = (synced: Synced) => sql`${unsent(synced)} and p."next_at" <= now()`

// The changes that may be sent, now or once they are due. A record that is being sent waits its turn, so it is made once and
// its changes arrive in order; the job that sends it goes on with the rest of it.
const sendable = (synced: Synced) => sql`"sync"."pending" p join ${synced.table} t on t.${sql.id(synced.key)} = ${keyValue(synced, sql`p."key"`)}
    where p."resource" = ${synced.name} and ${unsent(synced)} and not exists (select 1 from "sync"."pending" s where s."resource" = p."resource" and s."key" = p."key" and s."state" = 'sending')`

/** The records with changes to send, those tried least first. */
export const dueRecords = async (db: Db, synced: Synced) =>
  (await sql<Due>`select p."key", t.${sql.id(synced.remote)}::text as remote_key, (array_agg(p."actor" order by p."changed_at", p."id"))[1] as actor from ${sendable(synced)} and p."next_at" <= now()
    group by 1, 2 order by min(p."attempts"), min(p."changed_at") limit ${batch}`.execute(db)).rows

/** When the next change is due, which may have come meanwhile; undefined when none waits for its time. */
export const nextDue = async (db: Db, synced: Synced) =>
  (await sql<{ next_at: Date }>`select p."next_at" from ${sendable(synced)} order by p."next_at" limit 1`.execute(db)).rows[0]?.next_at

// Has the rest of a record to make go with its oldest change, as more of that, so one from before its resource sent anything
// is made whole, and what cannot go yet or is refused waits like any change.
const addRest = (trx: Db, synced: Synced, key: string) => {
  const columns = synced.pushed.map((name) => field(synced.entry, name).column)
  return sql`insert into "sync"."pending" ("resource", "key", "field", "old_value", "new_value", "actor", "transaction", "changed_at")
    select ${synced.name}, ${key}, f."name", 'null', r."row" -> f."col", o."actor", o."transaction", o."changed_at"
    from (select p."actor", p."transaction", p."changed_at" from "sync"."pending" p where p."resource" = ${synced.name} and p."key" = ${key} and ${waiting(synced)} order by p."changed_at", p."id" limit 1) o
      cross join (select to_jsonb(t) as "row" from ${synced.table} t where t.${sql.id(synced.key)} = ${keyValue(synced, sql`${key}::text`)}) r
      cross join unnest(${synced.pushed}::text[], ${columns}::text[]) as f("name", "col")
    where r."row" -> f."col" <> 'null' on conflict do nothing`.execute(trx)
}

/**
 * Takes the waiting changes of a record for sending; undefined when another job did. Where the source knows our users,
 * those of one person, and the others' in the next request, but a record to make goes whole, with the same id on each try.
 * Whether it is to be made is read here, as another job may have made it since the due ones were read.
 */
export const claim = (db: Db, synced: Synced, { key, actor }: Due) =>
  db.transaction().execute(async (trx): Promise<Claimed | undefined> => {
    await lockSynced(trx, synced)
    const { rows: [record] } = await sql<{ remote_key: string | null }>`select t.${sql.id(synced.remote)}::text as remote_key from ${synced.table} t where t.${sql.id(synced.key)} = ${keyValue(synced, sql`${key}::text`)}`.execute(trx)
    const remote_key = record?.remote_key ?? null
    if (remote_key === null) await addRest(trx, synced, key)
    const one = synced.sync.source.users !== undefined && remote_key !== null
    const { rows } = await sql<Value & { transaction: string }>`with p as (update "sync"."pending" p set "state" = 'sending', "sent_value" = "new_value", "claimed_at" = now(), "attempts" = "attempts" + 1
        where p."resource" = ${synced.name} and p."key" = ${key} and ${waiting(synced)} ${one ? sql`and p."actor" is not distinct from ${actor}` : sql``}
          and not exists (select 1 from "sync"."pending" s where s."resource" = p."resource" and s."key" = p."key" and s."state" = 'sending') returning p.*),
      logged as (${logging(synced, 'sent', sql`p`)}) select "field", "new_value"::text as value, "transaction"::text as transaction from p order by "changed_at", "id"`.execute(trx)
    if (rows.length === 0) return
    const claimed = { changes: byField(rows), actor, transactions: Object.fromEntries(rows.map((row) => [row.field, row.transaction])) }
    if (remote_key !== null) return { ...claimed, remote_key }
    const { rows: [creation] } = await sql<{ id: string }>`insert into "sync"."creations" as c ("resource", "key") values (${synced.name}, ${key}) on conflict ("resource", "key") do update set "key" = excluded."key" returning "id"`.execute(trx)
    return { ...claimed, createAs: creation!.id }
  })
