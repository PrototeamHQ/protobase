import { sql, type Expression } from 'kysely'
import type { Db } from '@protobase/query'
import type { CheckedFilter } from '@protobase/schema'
import { parentTargets, type ParentTarget } from './parent-access'
import type { ParentNode } from './parent-chain'
import { decidedKey, parentConditions, type DecidedParent } from './parent-checks'
import { stored, type StoredRecord } from './records'
import { andFilters, recordDecision, type RequestAccess } from './request-access'
import { columnId, keyConditions, returningList, scopeConditions, tableId, whereClause } from './sql-parts'
import { tenantScope } from './tenant'
import type { Row } from './types'
import { changedWhileWriting, denied } from './write-shared'

const nodeOf = (chain: ParentNode[], target: ParentTarget) => chain.find((node) => node.field === target.field && node.need === target.access)!

/** The parents `records` name that a record-level rule decides on in code. */
export const decidedTargets = (chain: ParentNode[], access: RequestAccess, records: Row[]) =>
  parentTargets(access.full, records).filter((target) => nodeOf(chain, target).inCode)

/** The whole row of the parent with key `key`, with its ETag, if the caller's access keeps it (`parentConditions`). */
export const readParent = async (db: Db, node: ParentNode, key: Expression<unknown>) => {
  const { entry, access } = node
  const keyColumn = columnId(entry.model.fields[entry.model.primaryKey[0]!]!)
  const query = sql`select ${returningList(entry)} from ${tableId(entry.model)} as t${whereClause([sql`${keyColumn} = ${key}`, ...parentConditions(node)])} limit 1`
  return stored(entry, (await query.execute(db)).rows[0] as Row | undefined, { etagFields: Object.keys(access.model.fields) })
}

/** The rows of `targets`, by target key, read at once: in one round trip on a database that runs each query as a batch. */
export const readTargets = async (db: Db, chain: ParentNode[], targets: ParentTarget[]) => {
  const rows = await Promise.all(targets.map((target) => readParent(db, nodeOf(chain, target), sql`${target.value}`)))
  return new Map(targets.map((target, i) => [target.key, rows[i]]))
}

/** The parent the stored record with key `key` names through `field`, as a key to read it by in the same round trip. */
export const parentOfStored = (access: RequestAccess, field: string, key: readonly (string | number)[]) => {
  const { entry, full } = access
  const conditions = [...scopeConditions(entry.model, tenantScope(entry, access.session)?.tenantValue), ...keyConditions(entry.model, key)]
  return sql<unknown>`(select t.${columnId(full.fields[field]!)} from ${tableId(entry.model)} as t${whereClause(conditions)})`
}

// What the parent's record-level rules decide on its row: false, or the filter the write checks on it, if any.
const decideOn = async (node: ParentNode, record: Row): Promise<CheckedFilter | undefined | false> => {
  const { access, need } = node
  const filters: CheckedFilter[] = []
  for (const operation of need === 'update' ? (['read', 'update'] as const) : (['read'] as const)) {
    if (!access.resolved.recordChecks.includes(operation)) continue
    const decision = await recordDecision(access, operation, record, operation === 'update' ? {} : undefined)
    if (decision === false) return false
    if (decision !== true) filters.push(decision)
  }
  return andFilters(filters)
}

/**
 * Decides on each of `targets` from its row as read (`rows`, by target key), as `parentGuard` would: a parent the caller
 * cannot read or its rules refuse answers the write's 403, and a row read for another key, as the record named another
 * parent by then, the 409 of a record that changed while it was checked.
 */
export const decideParents = async (chain: ParentNode[], access: RequestAccess, operation: string, targets: ParentTarget[], rows: ReadonlyMap<string, StoredRecord | undefined>) => {
  const decided = new Map<string, DecidedParent>()
  for (const target of targets) {
    const node = nodeOf(chain, target)
    const read = rows.get(target.key)
    if (!read) throw denied(access.entry, operation)
    if (String(read.record[node.entry.model.primaryKey[0]!]) !== String(target.value)) throw changedWhileWriting()
    const filter = await decideOn(node, read.record)
    if (filter === false) throw denied(access.entry, operation)
    decided.set(decidedKey(target), { resource: target.resource, need: target.access, value: target.value, etag: read.etag, ...(filter && { filter }) })
  }
  return decided
}
