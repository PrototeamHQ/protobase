import { scopeOfAny, type Scope } from '@protobase/query'
import { checkFilter, where, type CheckedFilter, type ResourceModel } from '@protobase/schema'
import { actable } from './actable'
import type { Deps } from './deps'
import type { Entry } from './registry'
import { andFilters, ownScope, requestAccess, trusted, type OtherTenant, type RequestAccess } from './request-access'
import { outsideTenant } from './tenant'
import type { Membership, ReadSession, Session, TenantValue } from './types'

/** A tenant a list reads, with the read row filter of the caller's access there. */
type TenantRead = { tenant: TenantValue; rowFilter?: CheckedFilter }

const sameTenant = (a: TenantValue, b: TenantValue) => String(a) === String(b)

// The person as a member of another tenant: the same user, with the roles they act with there.
const memberSession = (session: Session, membership: Membership): Session => ({
  ...session,
  user: { ...session.user, roles: membership.roles },
  tenant: membership.tenant,
  ...(session.organization && { organization: { id: membership.tenant } }),
})

// Another tenant joins the list only when the person's access there lists the resource and reads every field their own
// access lists, so the list shows no field their role there hides. A lookup field is left empty there instead, and so is
// what a reader field reads of one.
export const listsAsMuch = (own: RequestAccess, other: RequestAccess) => {
  if (!other.resolved.operations.list) return false
  const allowed = new Set([...other.resolved.readableFields, ...other.entry.addedReaders])
  const reads = (name: string): boolean => {
    if (Object.hasOwn(other.model.fields, name)) return true
    const field = own.model.fields[name]!
    return field.lookup !== undefined || (field.reader !== undefined && allowed.has(name) && field.reader.reads.every(reads))
  }
  return Object.keys(own.model.fields).every(reads)
}

/**
 * The other tenants a list of an `across` resource reads: those the person is a member of, each read as their access
 * there allows. None when the caller cannot see the tenant field, nor for a resource whose records keep to the parents
 * the caller reads, which are resolved in the own tenant only.
 */
export const memberTenants = async (access: RequestAccess): Promise<OtherTenant[]> => {
  const { deps, entry, session } = access
  const own = session.tenant
  if (!access.full.tenantAcross || !access.model.tenant || own === undefined || !session.memberships || access.parents.length > 0) return []
  const memberships = new Map((await session.memberships()).filter((membership) => !sameTenant(membership.tenant, own)).map((membership) => [String(membership.tenant), membership]))
  const reads = await Promise.all([...memberships.values()].map(async (membership) => {
    const other = await requestAccess(deps, entry, memberSession(session, membership))
    return listsAsMuch(access, other) ? [{ tenant: membership.tenant, access: other }] : []
  }))
  return reads.flat()
}

/** The caller's access in every organization at once, for a role granted it by name; undefined without one, or when it hides the tenant field. */
export const everyOrganizationAccess = async ({ deps, entry, everyOrganization }: RequestAccess): Promise<RequestAccess | undefined> => {
  if (!everyOrganization) return
  const every = await requestAccess(deps, entry, everyOrganization)
  return every.model.tenant === undefined ? undefined : every
}

// The same, where the resource's own rules let it list.
const everyListed = async (own: RequestAccess) => {
  const every = await everyOrganizationAccess(own)
  return every?.resolved.operations.list ? every : undefined
}

// The access as one whose lists read every tenant beside its own.
const acrossAll = (access: RequestAccess): RequestAccess => ({
  ...access,
  model: { ...access.model, tenantAcross: 'all' },
  readable: { ...access.readable, tenantAcross: 'all' },
})

/**
 * The access `/meta` describes: the caller's in their own tenant, whose lists read every tenant when `readingAccess` has
 * them do so, or without one that of a role that reads every tenant, which writes nothing.
 */
export const shownAccess = async (deps: Deps, entry: Entry, session: Session): Promise<RequestAccess> => {
  const own = await requestAccess(deps, entry, session)
  const every = await everyListed(own)
  if (!every) return own
  if (session.tenant === undefined) return every
  return listsAsMuch(own, every) ? acrossAll(own) : own
}

/**
 * The caller's access for a list-style read (a list, its counts, facets, charts and map, and the labels and photos it
 * brings), with the `others` it reads beside their own tenant: every tenant for a role granted that by name, and for a
 * resource whose lists read across them (`tenantAcross`) each tenant the person is a member of. Its lookup fields read
 * the linked records any of those accesses may, and with every tenant so do its relations' keys. The records of none
 * that the resource's `readWithoutOrganization` rule opens are of their own access (`ownScope`). Without a tenant of
 * their own, a role granted every one reads them all, and what that rule opens beside its grant's filter. With
 * `can`, each keeps to the records the caller may do that on, by the role it reads them with (`actable`).
 */
export const readingAccess = async (deps: Deps, entry: Entry, session: ReadSession, can?: string): Promise<RequestAccess> => {
  const access = await everyAccess(deps, entry, session)
  if (can === undefined) return access
  const others = await Promise.all((access.others ?? []).map(async (other) => ({ ...other, access: await actable(other.access, can) })))
  // What a rule opens of no organization is in none a role could act in, so an access on that alone is left with nothing
  return { ...(await actable(access, can)), others: others.filter((other) => !outsideTenant(entry, other.access.session, other.access.resolved)) }
}

const everyAccess = async (deps: Deps, entry: Entry, session: ReadSession): Promise<RequestAccess> => {
  const own = await requestAccess(deps, entry, session)
  if (session.everyOrganization) return own
  const every = await everyListed(own)
  if (entry.model.tenant && session.tenant === undefined) {
    if (!every) return own
    return withOthers(every, own.resolved.withoutOrganization && listsAsMuch(every, own) ? [{ access: own }] : [])
  }
  return withOthers(own, [...(await memberTenants(own)), ...(every && listsAsMuch(own, every) ? [{ access: every }] : [])])
}

// The access beside these others, with what its lookup fields and relations show of the records any of them reads.
const withOthers = async (access: RequestAccess, others: OtherTenant[]): Promise<RequestAccess> => {
  if (others.length === 0) return access
  const { deps, entry, session } = access
  const elsewhere = others.map((other) => other.access.session)
  const all = others.some((other) => other.tenant === undefined)
  const read = entry.model.lookups !== undefined || all ? await requestAccess(deps, entry, session, undefined, [], { elsewhere }) : access
  return { ...(all ? acrossAll(read) : read), others }
}

/** Whether a read beside another list, such as its labels or photos, lists anything under this access: with no tenant open, what belongs to one is out of reach. */
export const listsAny = ({ entry, session, resolved }: RequestAccess) => resolved.operations.list && !outsideTenant(entry, session, resolved)

// Ties each tenant to its own row filter, `(tenant = a AND filter of a) OR tenant = b OR ...`; none when no tenant has one.
const acrossFilter = (full: ResourceModel, reads: TenantRead[]): CheckedFilter | undefined => {
  if (reads.every((read) => read.rowFilter === undefined)) return undefined
  const tenantIs = (value: TenantValue) => {
    const checked = checkFilter(trusted(full), where.eq(full.tenant!, value as string))
    if (!checked.ok) throw new Error(`The tenant ${value} of "${full.name}" does not make a filter: ${checked.errors[0]!.message}`)
    return checked.filter
  }
  return { kind: 'or', args: reads.map((read) => andFilters([tenantIs(read.tenant), read.rowFilter])!), span: { start: 0, end: 0 } }
}

/** The query-layer scope of a list that reads these others beside the caller's own tenant, each with the row filter of their access there. */
export const scopeAcross = (access: RequestAccess, fullModel: ResourceModel, others: readonly OtherTenant[]): Scope => {
  const own = ownScope(access, fullModel)
  if (others.length === 0) return own
  if (own.withoutTenant || others.some((other) => other.tenant === undefined)) return scopeOfAny([own, ...others.map((other) => ownScope(other.access, fullModel))])
  const reads = [{ tenant: own.tenantValue!, rowFilter: own.rowFilter }, ...others.map(({ tenant, access: there }) => ({ tenant: tenant!, rowFilter: there.resolved.rowFilter.read }))]
  const rowFilter = acrossFilter(fullModel, reads)
  return { tenantValues: reads.map((read) => read.tenant), ...(rowFilter && { rowFilter }), fullModel }
}

/** The query-layer scope of a list-style read under an access `readingAccess` resolved: the caller's own tenant and its `others`. */
export const readScope = (access: RequestAccess, fullModel: ResourceModel = access.full): Scope => scopeAcross(access, fullModel, access.others ?? [])
