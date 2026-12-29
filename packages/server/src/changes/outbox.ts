import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ResourceModel } from '@protobase/schema'
import type { Row } from '../types'
import { quoteIdent } from './capture-sql'
import type { CapturedRow } from './coalesce'
import { batchIds, type OutboxSize } from './outbox-batch'

// A number as the database wrote it, so 64-bit integers and decimals keep every digit.
class ExactNumber {
  constructor(readonly source: string) {}
}

type Reviver = (key: string, value: unknown, context?: { source?: string }) => unknown

const exact: Reviver = (_key, value, context) => (typeof value === 'number' && context?.source !== undefined ? new ExactNumber(context.source) : value)

const plain = (value: unknown): unknown => {
  if (value instanceof ExactNumber) return Number(value.source)
  if (Array.isArray(value)) return value.map(plain)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]))
  return value
}

const textTypes = new Set(['bigint', 'decimal'])

/**
 * A captured row's columns from the JSON text the database stores: the columns of 64-bit integer and decimal fields as
 * their exact digits, other numbers as numbers. Needs a runtime that passes JSON.parse revivers the source text
 * (Node 21 and later, Bun).
 */
export const parseColumns = (text: string | null, model?: ResourceModel): Row | null => {
  if (text === null) return null
  const parsed = JSON.parse(text, exact as (key: string, value: unknown) => unknown) as Row
  const types = new Map(Object.values(model?.fields ?? {}).map((field) => [field.column, field.type]))
  return Object.fromEntries(
    Object.entries(parsed).map(([column, value]) => [column, value instanceof ExactNumber && textTypes.has(types.get(column) ?? '') ? value.source : plain(value)]),
  )
}

type OutboxRow = Omit<CapturedRow, 'old' | 'new' | 'actor'> & { old: string | null; new: string | null; actor: string | null }

const capturedRows = (models: readonly ResourceModel[], rows: readonly OutboxRow[]): CapturedRow[] => {
  const byName = new Map(models.map((model) => [model.name, model]))
  return rows.map(({ id, transaction, resource, op, old, new: columns, changed, actor, databaseRole, at }) => {
    const model = byName.get(resource)
    return { id, transaction, resource, op, old: parseColumns(old, model), new: parseColumns(columns, model), changed, actor: actor === null ? null : JSON.parse(actor), databaseRole, at }
  })
}

// Qualify the sort column in every read. The output alias id is text and would deliver 10 before 9.
const outboxColumns = sql`"id"::text as id, "transaction"::text as transaction, "resource", "op", "old"::text as old, "new"::text as new, "changed",
  "actor"::text as actor, "database_role" as "databaseRole", to_char("created_at" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at`

/** The oldest `limit` rows of the outbox that committed, in id order. */
export const readOutbox = async (db: Db, schema: string, models: readonly ResourceModel[], limit: number): Promise<CapturedRow[]> => {
  const { rows } = await sql<OutboxRow>`select ${outboxColumns}
    from ${sql.raw(`${quoteIdent(schema)}."outbox"`)} where "dispatch_after" <= now() order by "outbox"."id" limit ${limit}`.execute(db)
  return capturedRows(models, rows)
}

/**
 * The oldest rows of the outbox that committed, in id order: at most `limit`, and no more once their `old` and `new`
 * take `bytes` as stored, the first always, but each transaction among them whole within the `limit` rows (`batchIds`).
 * `more` when rows may be left, as the limit or the bytes cut the batch.
 */
export const readOutboxBatch = async (db: Db, schema: string, models: readonly ResourceModel[], limit: number, bytes: number) => {
  const outbox = sql.raw(`${quoteIdent(schema)}."outbox"`)
  // The sizes come from the stored values, so rows past the bound are never read whole.
  const { rows: sizes } = await sql<OutboxSize>`select "id"::text as id, "transaction"::text as transaction,
      coalesce(pg_column_size("old"), 0) + coalesce(pg_column_size("new"), 0) as size
    from ${outbox} where "dispatch_after" <= now() order by "outbox"."id" limit ${limit}`.execute(db)
  const ids = batchIds(sizes, bytes)
  if (ids.length === 0) return { rows: [], more: false }
  const { rows } = await sql<OutboxRow>`select ${outboxColumns} from ${outbox} where "id" = any(${ids}::bigint[]) order by "outbox"."id"`.execute(db)
  return { rows: capturedRows(models, rows), more: sizes.length === limit || ids.length < sizes.length }
}

/** Removes dispatched rows from the outbox. */
export const deleteOutbox = async (db: Db, schema: string, ids: readonly string[]) => {
  if (ids.length === 0) return
  await sql`delete from ${sql.raw(`${quoteIdent(schema)}."outbox"`)} where "id" = any(${ids}::bigint[])`.execute(db)
}
