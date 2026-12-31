import { sql } from 'kysely'
import type { ResolvedAccess } from '@protobase/schema'
import { forbidden } from './problem'
import type { Entry } from './registry'
import type { ReadSession, Session, TenantValue } from './types'

/**
 * Whether the records of a tenant-scoped resource are out of reach, since the session works in no tenant and reads not
 * every one, nor, by the caller's `resolved` access, those of none. Without it, whether they are whatever that says.
 */
export const outsideTenant = (entry: Entry, session: ReadSession, resolved?: ResolvedAccess) =>
  entry.model.tenant !== undefined && session.tenant === undefined && !session.everyOrganization
  && (resolved ? !resolved.withoutOrganization : !entry.source.accessRules.readWithoutOrganization)

/** The query-layer scope for the caller; a tenant-scoped resource without a tenant is refused. */
export const tenantScope = (entry: Entry, session: Session) => {
  if (!entry.model.tenant) return undefined
  if (session.tenant === undefined) throw forbidden('tenant-required', `Resource "${entry.name}" is tenant-scoped and the caller has no tenant`)
  return { tenantValue: session.tenant }
}

/**
 * The tenant one record is read in: the caller's, or `null`, no tenant, for a session that reads those of none, as one
 * that reads every organization does, whose other records are read in their own.
 */
export const recordTenant = (entry: Entry, session: ReadSession): TenantValue | null | undefined => {
  if (entry.model.tenant && (session.everyOrganization || session.withoutOrganization)) return null
  return tenantScope(entry, session)?.tenantValue
}

/** What keeps the rows kept about a record, its history and comments, to the tenant it is read in, by their `tenant_id`. */
export const ofRecordTenant = (entry: Entry, session: ReadSession) => {
  const tenant = recordTenant(entry, session)
  if (tenant === undefined) return sql``
  return tenant === null ? sql`and "tenant_id" is null` : sql`and "tenant_id" = ${String(tenant)}`
}
