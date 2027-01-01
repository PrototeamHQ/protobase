import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ResourceModel } from '@protobase/schema'
import { quoteIdent } from '../changes/capture-sql'
import { changesSchema, type EventsOptions } from '../changes/events-options'
import { resourceEntry } from '../schema-modules/resource-difference'
import type { ModuleInput, ModuleModel, ResourceEntry, ResourceReplaceable, SchemaModule } from '../schema-modules/schema-module'
import { syncIssuesSql, syncIssuesVersion } from './issues-sql'
import { syncPendingSql } from './pending-sql'
import { syncLogSql } from './sync-log-sql'
import { syncTablesSql } from './sync-sql'
import { dropTrackTriggersSql, trackFunctionSql, trackTriggers, trackTriggersSql, trackVersion, type TrackTriggers } from './track-sql'

export const hasSync = (model: ResourceModel) => model.sync !== undefined

/** Whether changes of a resource made here are sent to its source. */
export const sendsBack = (model: ResourceModel) => (model.sync?.pushed.length ?? 0) > 0

/** The triggers that keep the changes made here for the source, dropped once the resource sends none back. */
const triggers: ResourceReplaceable = {
  name: 'triggers',
  title: 'The triggers that keep the changes to send to the source of a table with a sync',
  version: 1,
  compatibleFrom: 1,
  sql: (_names, input) => trackTriggersSql(input as TrackTriggers),
  drop: (_names, table) => dropTrackTriggersSql(`${table.schema ? `${quoteIdent(table.schema)}.` : ''}${quoteIdent(table.name)}`, table),
  keptWhileOthers: false,
}

/** What the sync module takes from the app: each resource whose changes go to its source. */
export const syncInput = (models: readonly ResourceModel[], events?: EventsOptions): ModuleInput => ({
  names: {},
  resources: {
    [triggers.name]: Object.fromEntries(models.filter(sendsBack).map((model) => [model.name, { table: { ...(model.table.schema !== undefined && { schema: model.table.schema }), name: model.table.name }, input: trackTriggers(model, changesSchema(events)) }])),
  },
})

const versionOf = (what: string, found: string | null, latest: number) => {
  if (found === null) return
  if (Number(found) > latest) throw new Error(`Protobase's ${what} of the sync schema is at version ${found}, newer than the ${latest} this version of Protobase writes: upgrade Protobase`)
  return Number(found)
}

/**
 * The sync schema as the database has it: its steps by their tables, the view and the function at the versions their
 * comments carry, and each table with a trigger calling `track()` at no digest, so the next migration writes its
 * triggers again, or drops them from a table that sends nothing back.
 */
const readSync = async (db: Db, input: ModuleInput): Promise<ModuleModel | undefined> => {
  const { rows: [state] } = await sql<{ tables: boolean; log: boolean; pending: boolean; view: string | null; track: string | null }>`select to_regclass('sync.reads') is not null as tables, to_regclass('sync.log') is not null as log, to_regclass('sync.pending') is not null as pending,
    substring(obj_description(to_regclass('sync.issues'), 'pg_class') from '^Protobase sync (\\d+)$') as view, substring(obj_description(to_regprocedure('sync.track()'), 'pg_proc') from '^Protobase sync (\\d+)$') as track`.execute(db)
  if (!state!.tables) return
  const issues = versionOf('view', state!.view, syncIssuesVersion)
  const track = versionOf('function', state!.track, trackVersion)
  const { rows: found } = await sql<{ schema: string; table: string }>`select distinct n.nspname as schema, c.relname as table from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where not t.tgisinternal and t.tgfoid = to_regprocedure('sync.track()') order by 1, 2`.execute(db)
  const given = Object.entries(input.resources[triggers.name] ?? {})
  const entries = Object.fromEntries(found.map((one): [string, ResourceEntry] => {
    const [key, wanted] = given.find(([, { table }]) => table.name === one.table && (table.schema ?? 'public') === one.schema) ?? []
    // A table that sends nothing back any more is known by its schema and name, which no resource's name holds.
    return [key ?? `${one.schema}.${one.table}`, { ...(wanted ? resourceEntry(triggers, input.names, wanted) : { version: triggers.version, table: { schema: one.schema, name: one.table } }), digest: '' }]
  }))
  return {
    lastStep: state!.pending ? 3 : state!.log ? 2 : 1,
    replaceables: { ...(issues !== undefined && { issues }), ...(track !== undefined && { track }) },
    ...(found.length > 0 && { resources: { [triggers.name]: entries } }),
  }
}

/** The `sync` schema: where the reads of outside systems are, the changes to send to them, what went wrong, and the log. */
export const syncModule: SchemaModule = {
  label: 'the sync schema',
  title: 'Where the syncs with outside systems are',
  steps: [
    { step: 1, name: 'sync', title: 'The sync schema', additive: true, sql: () => `${syncTablesSql};` },
    { step: 2, name: 'sync-log', title: 'Why a sync stopped, and the log of the syncs', additive: true, sql: () => `${syncLogSql};` },
    { step: 3, name: 'sync-pending', title: 'The changes made here that a source does not have yet', additive: true, sql: () => `${syncPendingSql};` },
  ],
  replaceables: [
    { name: 'issues', title: 'What waits for a person in the syncs', version: syncIssuesVersion, compatibleFrom: 1, sql: () => `${syncIssuesSql};` },
    { name: 'track', title: 'The function that keeps the changes made here for their source', version: trackVersion, compatibleFrom: 1, sql: () => `${trackFunctionSql};` },
  ],
  resourceReplaceables: [triggers],
  read: readSync,
}
