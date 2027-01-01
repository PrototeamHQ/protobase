import { sql } from 'kysely'
import { batchEachQuery } from '@protobase/query'
import type { RecordSync, SyncItem } from '@protobase/schema/internal'
import { encodeKey, parseExactJson } from '@protobase/schema/internal'
import type { Deps } from '../deps'
import { namesOf } from '../history/names-of'
import { historyModel } from '../history/read-history'
import { notFound } from '../problem'
import { fetchFirstReadable, recordAccesses } from '../record-access'
import type { Entry } from '../registry'
import { requireOperation } from '../request-access'
import type { Session } from '../types'
import { isHeld } from './holding'
import { field, keyValue, syncedOf, type Synced } from './synced'

type Key = (string | number)[]
type Stored = Omit<SyncItem, 'changed_by' | 'old_value' | 'new_value' | 'source_value'> & { changed_by: string | null; old_value: string; new_value: string; source_value: string }

const utc = (column: string) => sql.raw(`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`)

/** The resource with its sync, for a request about it; not found for one without. */
export const syncedFor = (deps: Deps, entry: Entry): Synced => {
  const synced = entry.model.sync && syncedOf(deps.registry).find((one) => one.name === entry.name)
  if (!synced) throw notFound(`${entry.name} is not synced`)
  return synced
}

/** Whether the source has this record. */
export const inSource = async (deps: Pick<Deps, 'db'>, synced: Synced, key: Key) =>
  (await sql`select 1 from ${synced.table} t where t.${sql.id(synced.key)} = ${keyValue(synced, sql`${encodeKey(key)}::text`)} and t.${sql.id(synced.remote)} is not null`.execute(deps.db)).rows.length > 0

/** The changes of a record that its source does not have yet, of the fields the caller reads, who may read the record. */
export const readRecordSync = async (deps: Deps, entry: Entry, session: Session, key: Key): Promise<RecordSync> => {
  const synced = syncedFor(deps, entry)
  const accesses = await recordAccesses(deps, entry, session)
  requireOperation(accesses[0], 'read')
  const found = await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, (trx) => fetchFirstReadable(trx, accesses, key, 'hide', () => ({ fields: [field(entry, entry.model.primaryKey[0]!)] })))
  if (!found) throw notFound(`No ${entry.name} with this key`)
  const readable = Object.keys(historyModel(found.access).fields)
  const { rows } = await sql<Stored>`select p."field", p."state", p."refusal", case when p."state" = 'failed' then p."error" end as reason, p."ignored_at" is not null as ignored,
      p."old_value"::text as old_value, p."new_value"::text as new_value, coalesce(p."source_value", p."old_value")::text as source_value, p."actor" as changed_by, ${utc('p."changed_at"')} as changed_at,
      coalesce(s."name", s."email", p."source_by") as source_by, ${utc('p."source_at"')} as source_at
    from "sync"."pending" p left join "sync"."people" s on s."source" = ${synced.sync.source.name} and s."id" = p."source_by"
    where p."resource" = ${entry.name} and p."key" = ${encodeKey(key)} and p."field" = any(${readable}) and p."state" <> 'confirmed' order by p."field"`.execute(deps.db)
  const names = await namesOf(deps, rows.map((row) => row.changed_by))
  return {
    source: synced.sync.source.name,
    held: await isHeld(deps.db, synced),
    in_source: await inSource(deps, synced, key),
    items: rows.map(({ changed_by: by, ...row }) => ({
      ...row, old_value: parseExactJson(row.old_value), new_value: parseExactJson(row.new_value), source_value: parseExactJson(row.source_value),
      changed_by: by === null ? null : { id: by, ...(names[by] !== undefined && { name: names[by] }) },
    })),
  }
}
