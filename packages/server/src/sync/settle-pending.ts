import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { MappedRow } from './map-row'
import { overlapMs } from './overlap'
import { conflictOf, settle, type Met, type Settled } from './settle-rule'
import { logging } from './sync-log'
import { field, keysOf, type Synced } from './synced'

type Found = Met & { key: string; field: string; incoming: string }
type Decision = Settled & { key: string; field: string; incoming: string; at?: string; person?: string }

const decisions = (all: readonly Decision[]) =>
  sql`jsonb_to_recordset(${JSON.stringify(all.map(({ becomes, over: _, ...one }) => ({ ...one, ...becomes })))}::jsonb) as v("key" text, "field" text, "incoming" text, "event" text, "state" text, "takes" text, "at" timestamptz, "person" text)`

// The records of these rows that are here, by their key, held so that a save of one waits until the page is taken.
const recordsOf = async (trx: Db, synced: Synced, rows: readonly MappedRow[]) => {
  const [remote, key] = [sql.id(synced.remote), sql.id(synced.key)]
  const { rows: records } = await sql<{ remote_key: string; key: string }>`select t.${remote}::text as remote_key, t.${key}::text as key from ${synced.table} t
    where t.${remote} in ${keysOf(synced, rows.map((row) => row.key))} order by t.${key} for update`.execute(trx)
  const byRemote = new Map(rows.map((row) => [row.key, row]))
  return new Map(records.map((record) => [record.key, byRemote.get(record.remote_key)!]))
}

const byName = (values: ReadonlyArray<{ field: string; value: unknown }>) => Object.fromEntries(values.map(({ field: name, value }) => [name, String(value)]))

// Every value goes through its column's type here, so it is the same however it was written, such as a time in another zone.
// A relation to a record that is not here (`missing`) is empty in the row, but no value of ours: what it points to tells
// whether the source moved it since (`moved`), by the note of the last read.
const findChanges = async (trx: Db, synced: Synced, records: ReadonlyMap<string, MappedRow>, requestedAt: Date) => {
  const held = (row: ReturnType<typeof sql>) => sql`to_jsonb(jsonb_populate_record(null::${synced.table}, ${row})) -> f."col"`
  const one = (value: ReturnType<typeof sql>) => held(sql`jsonb_build_object(f."col", ${value})`)
  const { rows } = await sql<Found>`select p."key", p."field", p."state", v."incoming"::text as incoming, v."here" and v."incoming" = ${one(sql`p."new_value"`)} as "isOurs", (v."here" and v."incoming" = ${one(sql`p."old_value"`)}) or (not v."moved" and p."old_value" = 'null') as "isOld",
      p."source_value" is not null as "hasKept", p."source_value" is not null and case when v."here" then v."incoming" = ${one(sql`p."source_value"`)} else not v."moved" and p."source_value" = 'null' end as "isKept",
      coalesce(p."confirmed_at" >= ${requestedAt}, false) as stale, coalesce(p."confirmed_at" >= ${new Date(requestedAt.getTime() - overlapMs(synced))}, false) as late
    from jsonb_to_recordset(${JSON.stringify([...records].map(([key, row]) => ({ key, remote_key: row.key, row: row.values, looked: byName(row.lookups), missing: byName(row.unmatched) })))}::jsonb) as g("key" text, "remote_key" text, "row" jsonb, "looked" jsonb, "missing" jsonb)
      join "sync"."pending" p on p."resource" = ${synced.name} and p."key" = g."key"
      join unnest(${synced.pushed}::text[], ${synced.pushed.map((name) => field(synced.entry, name).column)}::text[]) as f("name", "col") on f."name" = p."field"
      left join "sync"."unmatched" u on u."resource" = p."resource" and u."remote_key" = g."remote_key" and u."field" = p."field"
      cross join lateral (select ${held(sql`g."row"`)} as "incoming", g."missing" ->> p."field" is null as "here", (g."looked" ->> p."field" = u."value") is not true as "moved") v for update of p`.execute(trx)
  return rows
}

/**
 * Settles the changes made here of these records before their rows, asked for at `requestedAt`, are written, and has the
 * rows keep ours where it stays: two reads, however many records there are. `refused`: for rows the database did not
 * take, so that theirs cannot come in place of ours, and waits for a person beside it.
 */
export const settlePending = async (trx: Db, synced: Synced, rows: readonly MappedRow[], requestedAt: Date, { refused = false } = {}) => {
  for (const row of rows) row.keeps = []
  const records = await recordsOf(trx, synced, rows)
  const ruleOf = (name: string) => {
    const rule = conflictOf(synced, name)
    return refused && rule === 'theirs' ? 'ask' : rule
  }
  if (records.size === 0) return
  const decided = (await findChanges(trx, synced, records, requestedAt)).map(({ key, field: name, incoming, ...met }): Decision => {
    const { at, person } = records.get(key)!
    return { key, field: name, incoming, ...settle(met, ruleOf(name)), ...(at !== undefined && { at }), ...(person !== undefined && { person }) }
  })
  for (const { key, field: name, over } of decided) {
    const row = records.get(key)!
    if (!over) row.keeps = [...(row.keeps ?? []), field(synced.entry, name).column]
  }
  const chosen = sql`p."resource" = ${synced.name} and p."key" = v."key" and p."field" = v."field"`
  const logged = decided.filter(({ event }) => event !== undefined)
  if (logged.length > 0) {
    await logging(synced, sql`v."event"`, sql`${decisions(logged)} join "sync"."pending" p on ${chosen}`, {
      actor: sql`case when v."event" = 'conflict' then p."actor" else ${synced.via} end`,
      theirs: sql`v."incoming"::jsonb`,
      reason: sql`case when v."event" in ('kept_ours', 'kept_theirs') then 'By the conflict setting of the field' end`,
    }).execute(trx)
  }
  const over = decided.filter((one) => one.over)
  if (over.length > 0) await sql`delete from "sync"."pending" p using ${decisions(over)} where ${chosen}`.execute(trx)
  const changed = decided.filter(({ becomes }) => becomes !== undefined)
  if (changed.length === 0) return
  await sql`update "sync"."pending" p set "state" = v."state", "old_value" = case when v."takes" = 'old_value' then v."incoming"::jsonb else p."old_value" end,
      "source_value" = case when v."takes" = 'source_value' then v."incoming"::jsonb end, "source_by" = case when v."takes" = 'source_value' then v."person" end, "source_at" = case when v."takes" = 'source_value' then coalesce(v."at", now()) end,
      "opened_at" = case when v."state" <> 'waiting' then coalesce(p."opened_at", now()) end, "ignored_at" = case when v."state" = 'failed' then p."ignored_at" end,
      "error" = case when v."state" = 'failed' then p."error" end, "attempts" = case when v."state" = 'waiting' then 0 else p."attempts" end, "next_at" = now()
    from ${decisions(changed)} where ${chosen}`.execute(trx)
}
