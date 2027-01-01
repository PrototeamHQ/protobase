import { batchEachQuery, shownWhereOf } from '@protobase/query'
import { sql } from 'kysely'
import { z } from 'zod'
import type { ResourceModel } from '@protobase/schema'
import { encodeKey } from '@protobase/schema/internal'
import { anonymousUserId } from '../anonymous'
import { quoteIdent } from '../changes/capture-sql'
import type { Deps } from '../deps'
import { parseParams } from '../params'
import { notFound } from '../problem'
import { fetchFirstReadable, recordAccesses } from '../record-access'
import type { Entry } from '../registry'
import { requireOperation, type RequestAccess } from '../request-access'
import { ofRecordTenant } from '../tenant'
import { sourceOfVia } from '../sync/sync-via'
import type { Row, Session } from '../types'
import { namesOf } from './names-of'

/** One change of a record as its reader may see it. */
export type HistoryItem = {
  id: string
  at: string
  operation: 'create' | 'update' | 'delete' | 'undelete'
  /** The fields an update changed that the reader may read, sensitive ones included. */
  changed: string[]
  /** The fields before and after that the reader may read, without sensitive and file fields. */
  before?: Row
  after?: Row
  /** The API's caller, with their name when the project's auth knows it; `null` for a write from elsewhere. */
  actor: { id: string; name?: string } | null
  /** What wrote for them, such as `sync:crm` for a change a sync brought. */
  via?: string
  /** The database role that wrote; `null` when unknown. */
  database_role: string | null
}

type HistoryRow = { id: string; at: string; operation: HistoryItem['operation']; changed: string[]; before: Row | null; after: Row | null; actor_id: string | null; via: string | null; database_role: string | null }

const params = z.object({
  page_size: z.coerce.number().int().min(0).max(100).optional(),
  page_token: z.string().regex(/^\d+$/, 'Use the next_page_token of the previous page').optional(),
  // The change one transaction made of the record, as a link to it names it.
  transaction: z.string().regex(/^\d{1,18}$/, 'Use the transaction of a change').optional(),
})

const defaultPageSize = 20

// Who a caller without a token is in a history, such as someone who sent a public form.
const visitorName = 'Visitor'

/**
 * The fields of a record whose kept values its reader may see. A change holds a relation's key as it was, whoever may read
 * that record, so a reader shown it on some rows only sees none.
 */
export const historyModel = ({ readable, model }: RequestAccess): ResourceModel => {
  const partly = (name: string) => Object.hasOwn(model.fields, name) && shownWhereOf(model.fields[name]!) !== undefined
  return { ...readable, fields: Object.fromEntries(Object.entries(readable.fields).filter(([name]) => !partly(name))) }
}

const picked = (row: Row | null, names: ReadonlySet<string>) => (row ? Object.fromEntries(Object.entries(row).filter(([name]) => names.has(name))) : undefined)

// A sync writes as `sync:<source>` where it knows no person; the source goes by its label.
const systemName = (id: string, { sync }: ResourceModel) => {
  const source = sourceOfVia(id)
  return sync && source === sync.source ? sync.label : source
}

// What the reader may see of a change; an update of only fields they may not read is none of theirs.
const shown = (row: HistoryRow, readable: ResourceModel, names: Record<string, string>): HistoryItem[] => {
  const values = new Set(Object.values(readable.fields).filter((field) => !field.sensitive && !field.file).map((field) => field.name))
  const changed = row.changed.filter((name) => Object.hasOwn(readable.fields, name))
  if (row.operation === 'update' && changed.length === 0) return []
  const before = picked(row.before, values)
  const after = picked(row.after, values)
  const name = row.actor_id === null ? undefined : row.actor_id === anonymousUserId ? visitorName : (names[row.actor_id] ?? systemName(row.actor_id, readable))
  return [{
    id: row.id,
    at: row.at,
    operation: row.operation,
    changed,
    ...(before && { before }),
    ...(after && { after }),
    actor: row.actor_id === null ? null : { id: row.actor_id, ...(name !== undefined && { name }) },
    ...(row.via !== null && { via: row.via }),
    database_role: row.database_role,
  }]
}

/**
 * A page of a record's history, newest first, for a caller who may read the record: the same tenant, row filter and
 * record-level rule as a get, a soft-deleted record included. Each change carries only the fields the caller may read.
 */
export const readHistory = async (deps: Deps, entry: Entry, session: Session, key: (string | number)[], query: Record<string, string>) => {
  const { schema } = deps.history ?? {}
  if (!schema || !entry.model.history) throw notFound(`${entry.name} keeps no history`)
  const { page_size, page_token, transaction } = parseParams(params, query)
  const size = page_size || defaultPageSize
  const accesses = await recordAccesses(deps, entry, session)
  requireOperation(accesses[0], 'read')
  const keyFields = entry.model.primaryKey.map((part) => entry.model.fields[part]!)
  const table = sql.raw(`${quoteIdent(schema)}."history"`)

  const found = await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, async (trx) => {
    const readable = await fetchFirstReadable(trx, accesses, key, entry.model.softDelete ? 'show' : 'hide', () => ({ fields: keyFields }))
    if (!readable) return undefined
    const { access } = readable
    const { rows } = await sql<HistoryRow>`select "id"::text as id, to_char("at" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at, "operation", "changed", "before", "after", "actor_id", "via", "database_role"
      from ${table} as h where "resource" = ${entry.name} and "record_key" = ${encodeKey(key)}
        ${ofRecordTenant(entry, access.session)}
        ${transaction === undefined ? sql`` : sql`and "transaction" = ${transaction}::bigint`}
        ${page_token === undefined ? sql`` : sql`and "id" < ${page_token}::bigint`}
      order by h."id" desc limit ${size + 1}`.execute(trx)
    return { access, rows }
  })
  if (!found) throw notFound(`No ${entry.name} with this key`)
  const { access, rows } = found
  const readable = historyModel(access)
  const page = rows.slice(0, size)
  const names = await namesOf(deps, page.map((row) => row.actor_id))
  return {
    items: page.flatMap((row) => shown(row, readable, names)),
    next_page_token: rows.length > size ? page.at(-1)!.id : '',
  }
}
