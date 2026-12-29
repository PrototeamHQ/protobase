import { createHash } from 'node:crypto'
import { modelHash, recordTable, recordTableSql, type RecordModel } from '@protobase/server/internal/migrations'

// The last lines of every migration Protobase writes: the statements that make the record of migrations when it is
// missing, then the insert of the file's own row, so the file records itself whichever runner applies it.

/** The line the record block starts with, followed by the file's id. */
export const recordMarker = '-- protobase:record'

/** Stable record ids for app migrations copied from a module. */
export const moduleMigrationPrefix = 'app-module:'

/**
 * What a file's row records; `additive` null when unknown, as for a file filled by hand, which `migrate` then fills.
 * `model` `inherited` takes the model, its hash and its physical names from the newest row, as a hand-written file
 * changes none of the framework's schema; `decisions`, what the snapshot decided, is the newest row's when left out.
 */
export type RecordRow = {
  id: string
  /** The file's number; null for a row no file inserts, such as a release's (`migrate-release`). */
  number: number | null
  name: string
  protobaseVersion: string
  model: { model: RecordModel; modelHash: string; physical: Record<string, unknown> } | 'inherited'
  /**
   * With a model of its own: whether its schema modules are the database's newest row's as it is applied, as a file that
   * changes the auth store alone leaves them, rather than the snapshot's, which the framework's steps after it make.
   */
  inheritsModules?: boolean
  decisions?: object
  additive: boolean | null
  /** Whether the file is done once its transaction commits: false when an `.after.sql` follows it. */
  completed: boolean
  /** The statements `migrate` runs once the row's transaction commits, when no file of the project holds them. */
  afterSql?: string
}

// The hash of the empty model, a row's before the framework's first.
const emptyModelHash = modelHash({})

const literal = (value: string | number | boolean | null) => {
  if (value === null) return 'null'
  if (typeof value !== 'string') return String(value)
  return `'${value.replaceAll("'", "''")}'`
}

/** The text before the file's record block, which its hash covers. */
export const textBeforeRecord = (text: string) => {
  const at = text.search(new RegExp(`^${recordMarker} `, 'm'))
  return at === -1 ? text : text.slice(0, at)
}

/** The SHA-256 of a file's text without its record block, with CRLF line endings read as LF. */
export const sqlHash = (text: string) => createHash('sha256').update(textBeforeRecord(text).replaceAll('\r\n', '\n')).digest('hex')

/** The id in a file's record block; `undefined` when it has none. */
export const recordId = (text: string) => new RegExp(`^${recordMarker} (\\S+)$`, 'm').exec(text)?.[1]

// A column of the newest row, or `empty` when there is none.
const newest = (column: string, empty: string) => `coalesce((select ${column} from ${recordTable} order by applied_at desc limit 1), ${empty})`

const json = (value: unknown) => `${literal(JSON.stringify(value))}::jsonb`

// A row's own model, with the newest row's schema modules in place of its own when it `inherits` them.
const stated = (model: RecordModel, inherits: boolean) => {
  if (!inherits) return json(model)
  const { modules: _, ...own } = model as { modules?: unknown }
  return `(${json(own)} || ${newest("case when model ? 'modules' then jsonb_build_object('modules', model->'modules') else '{}'::jsonb end", "'{}'::jsonb")})`
}

/** The statement that inserts `row` into the record, after the statements that make the record when it is missing. */
export const recordInsert = (row: RecordRow, hash: string | null) => {
  const columns = 'id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql'
  const model = row.model === 'inherited' ? [newest('model', "'{}'::jsonb"), newest('model_hash', literal(emptyModelHash)), newest('physical', "'{}'::jsonb")] : [stated(row.model.model, row.inheritsModules ?? false), literal(row.model.modelHash), json(row.model.physical)]
  const values = [
    literal(row.id),
    literal(row.number),
    literal(row.name),
    literal(row.protobaseVersion),
    ...model,
    row.decisions === undefined ? newest('decisions', 'null') : json(row.decisions),
    literal(row.additive),
    literal(hash),
    row.completed ? 'clock_timestamp()' : 'null',
    literal(row.afterSql ?? null),
  ].join(', ')
  return `${recordTableSql}\ninsert into ${recordTable} (${columns}) select ${values};\n`
}

/**
 * Whether a file's record block states the framework's model, as the files Protobase wrote before it applied its own
 * steps did, and those that change it by hand (`--custom --record-config`): `migrate` applies the framework's steps
 * after the last of them. A row that inherits the model does not.
 */
export const statesModel = (text: string) => recordId(text) !== undefined && !text.includes(newest('model', "'{}'::jsonb"))

/** The record block of the file whose text before it hashes to `hash`; `null` when that text is still to be written by hand. */
export const recordBlock = (row: RecordRow, hash: string | null) =>
  `${recordMarker} ${row.id}\n-- The row that records this migration as applied, which the server reads at startup.\n${recordInsert(row, hash)}`
