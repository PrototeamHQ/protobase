import { f, type FieldModel, type SyncDefinition, type SyncRow, type SyncRule } from '@protobase/schema'
import { convertCell, fieldModel, jsonCell, type ConvertOptions, type ConvertProblem } from '@protobase/schema/internal'
import type { Registry } from '../registry'
import { field, type Synced } from './synced'

// JSON writes numbers with a point, and a time that names no zone is taken as UTC, not as the server's own zone.
const options: ConvertOptions = { decimal: '.', dateOrder: 'dmy', zone: 'UTC' }

/** The value at a dotted path; undefined where the row has none. */
export const valueAt = (row: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((value, name) => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[name] : undefined), row)

/** An id or a cursor as text; undefined for what is none, such as an empty text. */
export const idText = (value: unknown) => (typeof value === 'number' || (typeof value === 'string' && value !== '') ? String(value) : undefined)

/** A row without an id, which has an empty one among the problems. */
export const withoutId = ({ sync }: Synced) => ({ key: '', problem: `has no id at "${sync.key.from}"` })

/** A relation to look up: the record whose `matchBy` field holds `value`. */
export type Lookup = { field: string; matchBy: string; value: unknown }

/** A relation whose record is not here, or whose value several records hold. */
export type Unmatched = { field: string; value: string; several: boolean }

/**
 * A row as the resource takes it, by column: `lookups` are the relations to find first and `unmatched` those not found,
 * `at` when it was last changed there and `person` who did, and `keeps` the columns that stay as they are here, as they
 * hold a change of ours.
 */
export type MappedRow = { key: string; values: Record<string, unknown>; lookups: Lookup[]; unmatched: Unmatched[]; at?: string; person?: string; keeps?: readonly string[] }

export type Mapped = { row: MappedRow } | { key: string; problem: string }

// For the people who run the app and its logs, not for a page, so they are in English.
const reasons: Record<ConvertProblem['id'], string> = {
  notNumber: 'is not a number',
  notWholeNumber: 'is not a whole number',
  tooLarge: 'is too large for the field',
  notBoolean: 'is neither true nor false',
  notDate: 'is not a date',
  hasTime: 'has a time of day, and the field holds a date',
  severalValues: 'fits several of the field\'s values',
  notOneOf: 'is not one of the field\'s values',
  notText: 'is not text',
  emptyRequired: 'is empty, and the field needs a value',
  nestedValue: 'is a nested value, which only a JSON field takes',
}

const worded = (name: string, { id, values }: ConvertProblem) => [name, values.cell, reasons[id]].filter((part) => part !== undefined).join(' ')

const parts = (rule: SyncRule) => (typeof rule === 'object' ? rule : { from: rule, matchBy: undefined })

const timeField = fieldModel('at', f.timestamp().optional())

// One that is no time is left out: it is only shown beside a conflict.
const timeAt = (row: SyncRow, path: string | undefined) => {
  if (path === undefined) return
  const time = convertCell(timeField, undefined, jsonCell(valueAt(row, path)), options)
  return time.ok && time.value !== null ? String(time.value) : undefined
}

/** The source's id of whoever changed the row last, where it says. */
export const personIn = ({ changedBy = [] }: SyncDefinition, row: SyncRow) => {
  return changedBy.map((path) => idText(valueAt(row, path))).find((id) => id !== undefined)
}

// A relation holds the key of its record, so it converts as that.
const held = (registry: Registry, own: FieldModel): FieldModel => {
  if (!own.relation) return own
  const target = registry.find(own.relation.resource)!
  return { ...held(registry, field(target, target.model.primaryKey[0]!)), nullable: own.nullable }
}

/** Fills the resource's fields from a row, dropping what the map leaves out; a value that does not fit its field sets the row aside. */
export const mapRow = (synced: Synced, registry: Registry, row: SyncRow): Mapped => {
  const { entry, sync } = synced
  const key = idText(valueAt(row, sync.key.from))
  if (key === undefined) return withoutId(synced)
  const values: Record<string, unknown> = {}
  const lookups: Lookup[] = []
  for (const [name, rule] of Object.entries(sync.map)) {
    const { from, matchBy } = parts(rule)
    const cell = jsonCell(typeof from === 'string' ? valueAt(row, from) : from(row))
    const own = field(entry, name)
    // An unknown relation is empty until its record is here, so one that may not be empty is checked when written.
    const target = matchBy === undefined ? own : { ...field(registry.find(own.relation!.resource)!, matchBy), nullable: true }
    const converted = convertCell(held(registry, target), undefined, cell, options)
    if (!converted.ok) return { key, problem: worded(name, converted.problem) }
    if (matchBy !== undefined && converted.value !== null) lookups.push({ field: name, matchBy, value: converted.value })
    else values[own.column] = converted.value
  }
  const at = timeAt(row, sync.changedAt)
  const person = personIn(sync, row)
  return { row: { key, values, lookups, unmatched: [], ...(at !== undefined && { at }), ...(person !== undefined && { person }) } }
}
