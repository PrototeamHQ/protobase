import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { parseExactJson } from '@protobase/schema/internal'
import { tableSql } from '../changes/capture-sql'
import type { Registry } from '../registry'
import type { MappedRow } from './map-row'
import { field, keyValue, type Synced } from './synced'
import { writeEach, type Problem } from './write-rows'

// The keys of the records whose `matchBy` holds each value, one query for all of them. The values become ones of the
// column they are compared with, so its index serves and a uuid in capitals or braces is the one it is.
const findKeys = async (db: Db, registry: Registry, resource: string, matchBy: string, values: readonly string[]) => {
  const target = registry.find(resource)!
  const table = sql.raw(tableSql(target.model))
  const { column } = field(target, matchBy)
  const { rows } = await sql<{ value: string; key: unknown }>`select g."value", t.${sql.id(field(target, target.model.primaryKey[0]!).column)} as key from unnest(${[...new Set(values)]}::text[]) as g("value")
    cross join lateral jsonb_populate_record(null::${table}, jsonb_build_object(${column}::text, g."value")) as v
    join ${table} t on t.${sql.id(column)} = v.${sql.id(column)}`.execute(db)
  const found = new Map<string, unknown[]>()
  for (const { value, key } of rows) found.set(value, [...(found.get(value) ?? []), key])
  return found
}

const findRelations = async (db: Db, synced: Synced, registry: Registry, rows: readonly MappedRow[]) => {
  for (const row of rows) row.unmatched = []
  for (const [name, rule] of Object.entries(synced.sync.map)) {
    if (typeof rule !== 'object' || rule.matchBy === undefined) continue
    const wanted = rows.flatMap((row) => row.lookups.filter((lookup) => lookup.field === name).map((lookup) => ({ row, value: String(lookup.value) })))
    if (wanted.length === 0) continue
    const own = field(synced.entry, name)
    const found = await findKeys(db, registry, own.relation!.resource, rule.matchBy, wanted.map((one) => one.value))
    for (const { row, value } of wanted) {
      const keys = found.get(value) ?? []
      row.values[own.column] = keys.length === 1 ? keys[0] : null
      if (keys.length !== 1) row.unmatched.push({ field: name, value, several: keys.length > 1 })
    }
  }
}

/**
 * Puts the related records' keys into the rows, and what it did not find in their `unmatched`; those stay empty, never
 * guessed. Gives the rows with a value the field it is looked up in cannot hold.
 */
export const matchRelations = (trx: Db, synced: Synced, registry: Registry, rows: readonly MappedRow[]): Promise<Problem[]> =>
  writeEach(trx, rows.filter((row) => row.lookups.length > 0), (some) => findRelations(trx, synced, registry, some))

/**
 * These values of a record as the source knows them: a relation is what its `matchBy` field holds. `unknown` are the
 * relations whose record the source has not got yet, such as one made here a moment ago.
 */
export const sourceValues = async (db: Db, synced: Synced, registry: Registry, values: Readonly<Record<string, unknown>>) => {
  const known: Record<string, unknown> = {}
  const unknown: string[] = []
  for (const [name, value] of Object.entries(values)) {
    const rule = synced.sync.map[name]
    if (typeof rule !== 'object' || rule.matchBy === undefined || value === null) {
      known[name] = value
      continue
    }
    const target = registry.find(field(synced.entry, name).relation!.resource)!
    const [table, key, matchBy] = [sql.raw(tableSql(target.model)), field(target, target.model.primaryKey[0]!).column, field(target, rule.matchBy).column]
    const { rows: [found] } = await sql<{ value: string | null }>`select nullif(to_jsonb(t) -> ${matchBy}::text, 'null')::text as value from ${table} t, jsonb_populate_record(null::${table}, ${JSON.stringify({ [key]: value })}::jsonb) v where t.${sql.id(key)} = v.${sql.id(key)}`.execute(db)
    if (found?.value) known[name] = parseExactJson(found.value)
    else unknown.push(name)
  }
  return { known, unknown }
}

/** Whether the resource looks up records of `resource`, so some of its own may wait for one. */
export const looksUp = ({ entry, sync }: Synced, resource: string) =>
  Object.entries(sync.map).some(([name, rule]) => typeof rule === 'object' && rule.matchBy !== undefined && field(entry, name).relation!.resource === resource)

/** Fills the relations that waited for a record that has come since, but for those with a change made here: one statement for each relation. */
export const matchWaiting = async (trx: Db, synced: Synced, registry: Registry) => {
  for (const [name, rule] of Object.entries(synced.sync.map)) {
    if (typeof rule !== 'object' || rule.matchBy === undefined) continue
    const own = sql.id(field(synced.entry, name).column)
    const target = registry.find(field(synced.entry, name).relation!.resource)!
    const table = sql.raw(tableSql(target.model))
    const matchBy = field(target, rule.matchBy).column
    // The kept texts become values of the columns they are compared with, so the columns' indexes serve.
    await sql`with matched as (
        select w."remote_key", (array_agg(c.${sql.id(field(target, target.model.primaryKey[0]!).column)}))[1] as key
        from "sync"."unmatched" w cross join lateral jsonb_populate_record(null::${table}, jsonb_build_object(${matchBy}::text, w."value")) as v
        join ${table} c on c.${sql.id(matchBy)} = v.${sql.id(matchBy)}
        where w."resource" = ${synced.name} and w."field" = ${name}
          and not exists (select 1 from "sync"."pending" p join ${synced.table} t on t.${sql.id(synced.key)} = ${keyValue(synced, sql`p."key"`)} where p."resource" = ${synced.name} and p."field" = ${name} and t.${sql.id(synced.remote)}::text = w."remote_key")
        group by w."remote_key" having count(*) = 1),
      gone as (delete from "sync"."unmatched" w using matched m where w."resource" = ${synced.name} and w."field" = ${name} and w."remote_key" = m."remote_key")
      update ${synced.table} as t set ${own} = m.key from matched m
        cross join lateral jsonb_populate_record(null::${synced.table}, jsonb_build_object(${synced.remote}::text, m."remote_key")) as v
        where t.${sql.id(synced.remote)} = v.${sql.id(synced.remote)} and t.${own} is null`.execute(trx)
  }
}
