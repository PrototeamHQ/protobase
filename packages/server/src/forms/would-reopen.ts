import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { CheckedFilter, ResourceModel } from '@protobase/schema'
import { withAuthor } from '../author'
import type { Deps } from '../deps'
import type { Entry } from '../registry'
import { andFilters, recordDecision, requestAccess } from '../request-access'
import { filterCondition, tableId, whereClause } from '../sql-parts'
import { tenantScope } from '../tenant'
import type { Row, Session } from '../types'

// Whether a row that is not there matches a filter, decided by the database as it decides for the rows that are
const matches = async (db: Db, full: ResourceModel, row: Row, filter: CheckedFilter) => {
  const columns = Object.fromEntries(Object.entries(row).map(([name, value]) => [full.fields[name]!.column, value]))
  const { rows } = await sql<{ found: boolean }>`select exists (select from jsonb_populate_record(null::${tableId(full)}, ${JSON.stringify(columns)}::jsonb) as t${whereClause(filterCondition(full, filter))}) as found`.execute(db)
  return rows[0]!.found
}

const defaultsOf = (full: ResourceModel): Row =>
  Object.fromEntries(Object.values(full.fields).flatMap(({ name, default: given }) => (given && 'value' in given ? [[name, given.value]] : [])))

/**
 * Whether the record a form would make of `values` could be read and changed again by who makes it, as its rules for rows
 * say. It tells whether to offer saving it unfinished; the save itself opens what it wrote before it commits.
 */
export const wouldReopen = async (deps: Deps, entry: Entry, session: Session, values: Row) => {
  const access = await requestAccess(deps, entry, session)
  const { full, resolved } = access
  const scope = tenantScope(entry, session)
  const row = withAuthor(access, {
    ...defaultsOf(full),
    ...values,
    ...(full.tenant && scope && { [full.tenant]: scope.tenantValue }),
    // As a create sets it for a role that creates only its own
    ...(full.owner && resolved.rowFilter.create && { [full.owner]: session.user.id }),
  })
  for (const operation of ['read', 'update'] as const) {
    const decision = resolved.recordChecks.includes(operation) ? await recordDecision(access, operation, row) : resolved.operations[operation]
    if (decision === false) return false
    const filter = andFilters([resolved.rowFilter[operation], decision === true ? undefined : decision])
    if (filter && !(await matches(deps.db, full, row, filter))) return false
  }
  return true
}
