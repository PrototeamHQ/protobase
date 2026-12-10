import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ResourceModel } from '@protobase/schema'
import { quoteIdent } from '../changes/capture-sql'
import { resourceEntry } from '../schema-modules/resource-difference'
import type { ModuleInput, ModuleModel, ResourceEntry, ResourceReplaceable, SchemaModule } from '../schema-modules/schema-module'
import { changesSchema, type EventsOptions } from '../changes/events-options'
import { effectsFunctionsSql, effectsFunctionsVersion, effectsSchema, effectsTablesSql, effectTriggerNames, effectTriggers, effectTriggersSql, type EffectTriggers } from './effects-sql'

/**
 * The triggers of a resource with effects: the one that refuses a truncate and the one that keeps its deletes while the
 * capture is off, following its fields as `capture()`'s do. Dropped once the resource has none: the changes the effects
 * already took are still run, and its rows are no longer theirs to watch.
 */
const triggers: ResourceReplaceable = {
  name: 'triggers',
  title: 'The triggers that refuse a truncate and keep the deletes of a table with effects',
  version: 1,
  compatibleFrom: 1,
  sql: (_names, input) => effectTriggersSql(input as EffectTriggers),
  drop: (_names, table) => {
    const on = `${table.schema ? `${quoteIdent(table.schema)}.` : ''}${quoteIdent(table.name)}`
    return effectTriggerNames(table).map((name) => `drop trigger if exists ${quoteIdent(name)} on ${on};`).join('\n')
  },
  keptWhileOthers: false,
}

const tableOf = ({ table }: ResourceModel) => ({ ...(table.schema !== undefined && { schema: table.schema }), name: table.name })

/** What the effects module takes from the app: the schema of the change capture, and each resource with effects. */
export const effectsInput = (models: readonly ResourceModel[], events?: EventsOptions): ModuleInput => ({
  names: { changes: changesSchema(events) },
  resources: { [triggers.name]: Object.fromEntries(models.filter(hasEffects).map((model) => [model.name, { table: tableOf(model), input: effectTriggers(model) }])) },
})

/** Whether a resource has effects, its fields' or its own. */
export const hasEffects = (model: ResourceModel) => (model.effects ?? []).length > 0

const rowsOf = async <R>(db: Db, query: ReturnType<typeof sql<R>>) => (await query.execute(db)).rows

/**
 * The effects schema as the database has it: step 1 once its tables are there, its functions at the version their
 * comments carry, and each table with a trigger calling `refuse_truncate()` at no digest, so the next migration writes
 * its triggers again, or drops them from a table no resource with effects has.
 */
const readEffects = async (db: Db, input: ModuleInput): Promise<ModuleModel | undefined> => {
  const [state] = await rowsOf(db, sql<{ tables: boolean; version: string | null }>`select to_regclass('${sql.raw(effectsSchema)}.pending') is not null and to_regclass('${sql.raw(effectsSchema)}.dead') is not null as tables,
    substring(obj_description(to_regprocedure('${sql.raw(effectsSchema)}.refuse_truncate()'), 'pg_proc') from '^Protobase effects (\\d+)$') as version`)
  if (!state!.tables) return
  const version = state!.version === null ? undefined : Number(state!.version)
  if (version !== undefined && version > effectsFunctionsVersion) throw new Error(`Protobase's functions of the effects schema are at version ${version}, newer than the ${effectsFunctionsVersion} this version of Protobase writes: upgrade Protobase`)
  const found = await rowsOf(
    db,
    sql<{ schema: string; table: string; name: string }>`select n.nspname as schema, c.relname as table, t.tgname as name from pg_trigger t join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and t.tgfoid = to_regprocedure('${sql.raw(effectsSchema)}.refuse_truncate()') order by n.nspname, c.relname`,
  )
  const given = Object.entries(input.resources[triggers.name] ?? {})
  const entries: Record<string, ResourceEntry> = {}
  for (const one of found) {
    const [key, wanted] = given.find(([, resource]) => resource.table.name === one.table && (resource.table.schema ?? 'public') === one.schema) ?? []
    // A table no resource with effects has any more is known by its schema and name, which no resource's name holds.
    entries[key ?? `${one.schema}.${one.table}`] = { ...(wanted ? resourceEntry(triggers, input.names, wanted) : { version: triggers.version, table: { schema: one.schema, name: one.table } }), digest: '' }
  }
  return { lastStep: 1, replaceables: version === undefined ? {} : { functions: version }, names: input.names, ...(Object.keys(entries).length > 0 && { resources: { [triggers.name]: entries } }) }
}

/**
 * The `effects` schema: the changes effects have still to act on and the dead letters, the page's view of them, and the
 * triggers of each table with effects. Its tables are never dropped.
 */
export const effectsModule: SchemaModule = {
  label: 'the effects schema',
  title: 'The changes effects have still to act on, and their dead letters',
  steps: [{ step: 1, name: 'effects', title: 'The effects schema: the pending changes and the dead letters', additive: true, sql: () => `${effectsTablesSql()};` }],
  replaceables: [{ name: 'functions', title: 'The dead letters page and the refusal to truncate', version: effectsFunctionsVersion, compatibleFrom: effectsFunctionsVersion, sql: (names) => `${effectsFunctionsSql(names.changes!)};` }],
  resourceReplaceables: [triggers],
  read: readEffects,
}
