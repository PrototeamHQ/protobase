import { sql, type SqlBool } from 'kysely'

import type { Db } from '@protobase/query'
import { actionRows } from './record-grants/actions'
import { parentGuard } from './parent-access'
import { fetchRecords, recordKey } from './records'
import { andFilters, recordDecision, type RequestAccess } from './request-access'
import { aliasedColumn, columnId, filterCondition, scopeConditions, tableId, whereClause } from './sql-parts'
import { tenantScope } from './tenant'
import type { Row } from './types'

export type RowPermissions = { update: boolean; delete: boolean; actions?: string[] }

// Keys among `rows` of the caller's tenant that satisfy a row filter, if any, decided by the database with the same semantics as reads.
const matching = async (trx: Db, access: RequestAccess, rows: Row[], filter?: ReturnType<typeof andFilters>) => {
  const { full } = access
  const keyFields = full.primaryKey.map((name) => full.fields[name]!)
  const tuples = rows.map((row) => sql`(${sql.join(keyFields.map((field) => row[field.name] as string | number))})`)
  const tenant = tenantScope(access.entry, access.session)?.tenantValue
  const conditions = [...scopeConditions(full, tenant), ...filterCondition(full, filter), sql<SqlBool>`(${sql.join(keyFields.map(columnId))}) in (${sql.join(tuples)})`]
  const found = await sql<Row>`select ${sql.join(keyFields.map(aliasedColumn))} from ${tableId(full)} as t${whereClause(conditions)}`.execute(trx)
  return new Set(found.rows.map((row) => recordKey(access.entry, row)))
}

// Whether each row is one a list brings from another tenant, which is written only from its own, or from none: a list
// across tenants reads the tenant field for it (`listRecords`), any other asks the database, as the field may be hidden.
const elsewhere = async (trx: Db, access: RequestAccess, rows: Row[]): Promise<boolean[]> => {
  const { full, model, session, resolved } = access
  if (full.tenant !== undefined && model.tenantAcross !== undefined) return rows.map((row) => String(row[full.tenant!]) !== String(session.tenant))
  if (!resolved.withoutOrganization || rows.length === 0) return rows.map(() => false)
  const own = await matching(trx, access, rows)
  return rows.map((row) => !own.has(recordKey(access.entry, row)))
}

// A session that reads every organization, or records of none, works in none it could write them in.
const writesNone = ({ entry, session }: RequestAccess) =>
  session.everyOrganization || session.withoutOrganization || (entry.model.tenant !== undefined && session.tenant === undefined)

export const recordActions = ({ model }: RequestAccess['entry']) =>
  model.recordGrants?.actions.filter((name) => Object.hasOwn(model.actionCapabilities ?? {}, name))

// List callers can switch off update and delete hints without losing the action buttons.
export const actionPermissions = async (trx: Db, access: RequestAccess, rows: Row[], actions: string[], away?: boolean[]) => {
  const { entry, session } = access
  if (writesNone(access)) return rows.map(() => ({ actions: [] }))
  const outside = away ?? (await elsewhere(trx, access, rows))
  const keys = rows.map((row) => entry.model.primaryKey.map((name) => row[name] as string | number))
  const { registry, accessOptions, grantNames } = access.deps
  const found = await actionRows(trx, { ...accessOptions, grantNames, findResource: registry.find }, session, entry, keys, actions)
  const byKey = new Map(found.map(({ key, allowed }) => [JSON.stringify(key), actions.filter((_, i) => allowed[i])]))
  return rows.map((row, i) => ({ actions: outside[i] ? [] : byKey.get(JSON.stringify(keys[i])) ?? [] }))
}

/**
 * What the caller may do with each of these (exposed) rows, nothing for a session that works in no organization
 * (`writesNone`): the row must be of the caller's tenant, the operation must be allowed, the row must match the operation's row filter (checked in the database), a record-level rule must pass
 * for the stored record, and its parents (`.parent()`) must allow writing it. This only informs the UI; every write is
 * checked again by the write pipeline.
 */
export const rowPermissions = async (trx: Db, access: RequestAccess, rows: Row[]): Promise<RowPermissions[]> => {
  const { resolved, entry, session } = access
  if (writesNone(access)) return rows.map(() => ({ update: false, delete: false, ...(recordActions(entry)?.length && { actions: [] }) }))
  const away = await elsewhere(trx, access, rows)
  const result = rows.map((_, i): RowPermissions => ({ update: !away[i], delete: !away[i] }))
  if (rows.length === 0) return result
  for (const operation of ['update', 'delete'] as const) {
    if (!resolved.operations[operation]) {
      result.forEach((permissions) => { permissions[operation] = false })
      continue
    }
    const filter = resolved.rowFilter[operation]
    if (filter) {
      const allowed = await matching(trx, access, rows, filter)
      rows.forEach((row, i) => { if (!allowed.has(recordKey(access.entry, row))) result[i]![operation] = false })
    }
    if (!resolved.recordChecks.includes(operation)) continue
    const tenant = tenantScope(entry, session)?.tenantValue
    const asked = rows.filter((_, i) => result[i]![operation])
    const storedRows = await fetchRecords(trx, entry, asked.map((row) => access.full.primaryKey.map((name) => row[name] as string | number)), tenant)
    for (const [i, row] of rows.entries()) {
      if (!result[i]![operation]) continue
      const stored = storedRows.get(recordKey(entry, row))
      if (!stored) { result[i]![operation] = false; continue }
      const decision = await recordDecision(access, operation, stored.record)
      if (decision === false) { result[i]![operation] = false; continue }
      if (decision !== true) result[i]![operation] = (await matching(trx, access, [row], decision)).size > 0
    }
  }
  const actions = recordActions(entry)
  if (actions?.length) {
    const permissions = await actionPermissions(trx, access, rows, actions, away)
    permissions.forEach(({ actions }, i) => { result[i]!.actions = actions })
  }
  await withParents(trx, access, rows, result)
  return result
}

// From the stored row, since the exposed one may lack a hidden relation; unlocked, as this runs in a read-only transaction.
const withParents = async (trx: Db, access: RequestAccess, rows: Row[], result: RowPermissions[]) => {
  const { full, entry, session } = access
  if (!full.parents?.length) return
  const guard = parentGuard(trx, access, false)
  const fields = [...new Set([...full.primaryKey, ...full.parents.map((parent) => parent.field)])].map((name) => full.fields[name]!)
  const tenant = tenantScope(entry, session)?.tenantValue
  const asked = rows.filter((_, i) => result[i]!.update || result[i]!.delete)
  const storedRows = await fetchRecords(trx, entry, asked.map((row) => full.primaryKey.map((name) => row[name] as string | number)), tenant, { fields })
  for (const [i, row] of rows.entries()) {
    const permissions = result[i]!
    if (!permissions.update && !permissions.delete) continue
    const stored = storedRows.get(recordKey(entry, row))
    const allowed = stored !== undefined && (await guard(stored.record))
    permissions.update &&= allowed
    permissions.delete &&= allowed
  }
}

