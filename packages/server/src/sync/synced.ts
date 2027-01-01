import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { FieldModel, SyncDefinition } from '@protobase/schema'
import { canConvert } from '@protobase/schema/internal'
import { tableSql } from '../changes/capture-sql'
import type { Entry, Registry } from '../registry'
import { overlapMs, recheckMs } from './overlap'
import { syncVia } from './sync-via'

/** What is read of a resource: every record, those changed since, and those deleted since. */
export type ReadName = 'everything' | 'changed' | 'deleted'

/** A resource with a sync, with what its statements name often. */
export type Synced = {
  name: string
  entry: Entry
  sync: SyncDefinition
  /** Its table as SQL. */
  table: ReturnType<typeof sql.raw>
  /** The column of its key, and the one of the source's id. */
  key: string
  remote: string
  via: string
  /** The fields whose changes made here go to the source. */
  pushed: readonly string[]
}

export const field = (entry: Entry, name: string): FieldModel => entry.model.fields[name]!

// Whether a value of the source can be compared with what the field's column holds. One the database computes has a column too.
const isComparable = (field: FieldModel) => canConvert(field) && !field.encrypted && (field.relation?.columns.length ?? 1) === 1

// The field a relation is found by is another resource's, which the resource itself cannot check.
const checkRelations = (registry: Registry, { name, entry, sync }: Synced) => {
  for (const [filled, rule] of Object.entries(sync.map)) {
    if (typeof rule !== 'object' || rule.matchBy === undefined) continue
    const { resource } = field(entry, filled).relation!
    const by = registry.find(resource)?.model.fields[rule.matchBy]
    if (!by || !isComparable(by)) throw new Error(`Resource "${name}": its sync finds "${filled}" by "${rule.matchBy}", which is not a field of "${resource}" that a value of the source can be compared with`)
  }
}

// A time that is none stops the app as it starts, not a read hours later.
const checkTimes = (synced: Synced) => {
  overlapMs(synced)
  recheckMs(synced)
}

export const syncedOf = (registry: Registry): Synced[] =>
  registry.entries.flatMap((entry) => {
    const { model } = entry
    if (!model.sync) return []
    const sync = entry.source.syncDefinition?.()
    if (!sync) throw new Error(`Resource "${model.name}": its sync has no code: build the resource with resource(), which keeps it`)
    const synced: Synced = { name: model.name, entry, sync, table: sql.raw(tableSql(model)), key: field(entry, model.primaryKey[0]!).column, remote: field(entry, model.sync.key).column, via: syncVia(sync.source.name), pushed: model.sync.pushed }
    checkRelations(registry, synced)
    checkTimes(synced)
    return [synced]
  })

/** Holds the resource until the transaction ends, so what two jobs take of it is written one after the other. */
export const lockSynced = (trx: Db, { name }: Synced) => sql`select 1 from "sync"."resources" where "resource" = ${name} for update`.execute(trx)

/** These ids of the source as the column that keeps them holds them, so its index serves. */
export const keysOf = ({ remote, table }: Synced, keys: readonly string[]) =>
  sql`(select v.${sql.id(remote)} from jsonb_populate_recordset(null::${table}, ${JSON.stringify(keys.map((key) => ({ [remote]: key })))}::jsonb) v)`

/** The key of a record, given as text, as its column holds it, so its index serves. */
export const keyValue = ({ key: column, table }: Synced, key: ReturnType<typeof sql>) =>
  sql`(select v.${sql.id(column)} from jsonb_populate_record(null::${table}, jsonb_build_object(${column}::text, ${key})) v)`

/** The database's clock, which orders what this app did: a read it asked for and a change the source took. */
export const databaseNow = async (db: Db) => (await sql<{ now: Date }>`select clock_timestamp() as now`.execute(db)).rows[0]!.now
