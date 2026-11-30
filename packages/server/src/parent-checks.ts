import { sql, type Expression, type RawBuilder, type SqlBool } from 'kysely'
import { parentCondition } from '@protobase/query'
import type { CheckedFilter, ParentAccess } from '@protobase/schema'
import { ifMatchCondition } from './etag'
import { parentTargets, type ParentTarget } from './parent-access'
import type { ParentNode } from './parent-chain'
import type { Entry } from './registry'
import { targetFilter, type RequestAccess } from './request-access'
import { columnId, filterCondition, scopeConditions, tableId, whereClause } from './sql-parts'
import { tenantScope } from './tenant'
import type { Row } from './types'
import { check, isWritten, parentChanged, parentRewritten, refusedByParent } from './write-checks'

/**
 * A parent a record-level rule decided on in code, from the read before the write: its resource, the access decided on,
 * its key, its ETag as read, which the write requires unchanged, and the filter the rules returned, which the write
 * checks on it.
 */
export type DecidedParent = { resource: string; need: ParentAccess; value: string | number; etag: string; filter?: CheckedFilter }

/** A decision's key: the parent and the access decided on, as two relations may name one parent with either need. */
export const decidedKey = (target: Pick<ParentTarget, 'key' | 'access'>) => JSON.stringify([target.key, target.access])

const keyColumn = (entry: Entry) => columnId(entry.model.fields[entry.model.primaryKey[0]!]!)

/**
 * What the caller's access asks of the parent row aliased `t`, as `parentGuard` reads it: the read row filter, tenant,
 * soft delete and the parents they read, and for `update` the update row filter; `filter` is what a record-level rule
 * returned. An access that does not allow the need at all, or a tenant-scoped parent for a session without a tenant,
 * keeps no row; the condition stays false rather than throwing, so a record that names no parent still passes.
 */
export const parentConditions = (node: ParentNode, filter?: CheckedFilter): Expression<SqlBool>[] => {
  const { entry, access } = node
  if (!node.allowed) return [sql<SqlBool>`false`]
  if (entry.model.tenant && access.session.tenant === undefined) return [sql<SqlBool>`false`]
  return [
    ...scopeConditions(entry.model, tenantScope(entry, access.session)?.tenantValue),
    ...filterCondition(entry.model, targetFilter(access, 'read')),
    ...access.parents.map(parentCondition),
    ...(node.need === 'update' ? filterCondition(entry.model, access.resolved.rowFilter.update) : []),
    ...filterCondition(entry.model, filter),
  ]
}

/** The condition `key` is a parent row that meets `conditions`, which it locks FOR NO KEY UPDATE until the batch commits. */
export const lockedParent = (entry: Entry, key: Expression<unknown>, conditions: Expression<SqlBool>[]) =>
  sql<SqlBool>`exists (select from ${tableId(entry.model)} as t${whereClause([sql<SqlBool>`${keyColumn(entry)} = ${key}`, ...conditions])} for no key update)`

// The key of the record `entry`'s row with key `key` names through `field`.
const named = (node: ParentNode, field: string, key: Expression<unknown>) =>
  sql<unknown>`(select t.${columnId(node.access.full.fields[field]!)} from ${tableId(node.entry.model)} as t where ${keyColumn(node.entry)} = ${key})`

/**
 * The checks on the parent with key `key`, then on its own parents, each locked in that order. `key` is a value, or a
 * subquery that gives null for a record that names no parent, which passes.
 */
const nodeChecks = (node: ParentNode, key: Expression<unknown>, nullable: boolean, decided?: DecidedParent): RawBuilder<unknown>[] => {
  const passes = lockedParent(node.entry, key, parentConditions(node, decided?.filter))
  return [
    ...(decided ? check(parentChanged, lockedParent(node.entry, key, ifMatchCondition(node.entry, decided.etag))) : []),
    ...check(refusedByParent, nullable ? sql<SqlBool>`${key} is null or ${passes}` : passes),
    ...node.parents.flatMap((parent) => nodeChecks(parent, named(node, parent.field, key), true)),
  ]
}

/**
 * The checks the write batch makes, before it writes, on the parents `records` name, in `parentTargets`' order; a parent
 * decided in code (`decided`, by `decidedKey`) must still have its ETag as read.
 */
export const parentsBefore = (chain: ParentNode[], access: RequestAccess, records: Row[], decided: ReadonlyMap<string, DecidedParent>) =>
  parentTargets(access.full, records).flatMap((target) => {
    const node = chain.find((candidate) => candidate.field === target.field && candidate.need === target.access)!
    const read = decided.get(decidedKey(target))
    if (node.inCode && !read) throw new Error(`Parent "${target.field}" of "${access.entry.name}" is decided in code but was not read`)
    return nodeChecks(node, sql`${target.value}`, false, read)
  })

/**
 * The checks on the parents of the row as written (`noteWrittenKey`), as a default, trigger or moving update leaves
 * them. A parent decided in code must be one decided before the write, with its ETag as read: one the write's own
 * triggers changed, or a parent only the row as written names, fails with `parentRewritten`, and the write runs again
 * in its transaction, where the rules decide on the parent as written. Its conditions and its own parents are checked
 * again too, as the write's triggers may have changed them.
 */
export const parentsWritten = (chain: ParentNode[], access: RequestAccess, decided: ReadonlyMap<string, DecidedParent>) =>
  chain.flatMap((node) => {
    const { entry, full } = access
    const key = sql<unknown>`(select t.${columnId(full.fields[node.field]!)} from ${tableId(entry.model)} as t where ${isWritten(entry.model)})`
    if (!node.inCode) return nodeChecks(node, key, true)
    const reads = [...decided.values()].filter((read) => read.resource === node.entry.name && read.need === node.need)
    const unchanged = reads.map((read) => sql<SqlBool>`(${key} = ${read.value} and ${lockedParent(node.entry, sql`${read.value}`, ifMatchCondition(node.entry, read.etag))})`)
    const either = (conditions: Expression<SqlBool>[]) => sql<SqlBool>`${key} is null${conditions.length === 0 ? sql`` : sql` or ${sql.join(conditions, sql` or `)}`}`
    // Unchanged, the rule's decision holds; its filter, the caller's rules on it and its own parents are checked again
    const allowed = reads.map((read) => sql<SqlBool>`(${key} = ${read.value} and ${lockedParent(node.entry, sql`${read.value}`, parentConditions(node, read.filter))})`)
    return [
      ...check(parentRewritten, either(unchanged)),
      ...check(refusedByParent, either(allowed)),
      ...node.parents.flatMap((parent) => nodeChecks(parent, named(node, parent.field, key), true)),
    ]
  })
