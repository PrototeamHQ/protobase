import type { Db } from '@protobase/query'
import type { Deps } from './deps'
import { fetchReadable } from './fetch-readable'
import { everyOrganizationAccess } from './read-scope'
import type { Shape } from './records'
import type { Entry } from './registry'
import { andFilters, requestAccess, type RequestAccess } from './request-access'
import type { DeletedRows } from './sql-parts'
import type { Session } from './types'

/**
 * The accesses one record is read with, in turn: the caller's in the organization the session works in, then theirs on
 * the records of none, for a role that reads every organization or by the resource's `readWithoutOrganization` rule, each
 * where the resource's own rules allow that read. A record of another organization is read in that one.
 */
export const recordAccesses = async (deps: Deps, entry: Entry, session: Session): Promise<[RequestAccess, ...RequestAccess[]]> => {
  const own = await requestAccess(deps, entry, session)
  const ofNone = [await everyOrganizationAccess(own), withoutOrganizationAccess(own)].filter((access): access is RequestAccess => access?.resolved.operations.read === true)
  const [first, ...rest] = ofNone
  if (!first) return [own]
  return session.tenant === undefined ? [first, ...rest] : [own, ...ofNone]
}

const withoutOrganizationAccess = (own: RequestAccess): RequestAccess | undefined => {
  const { withoutOrganization, rowFilter } = own.resolved
  if (!withoutOrganization) return
  const read = andFilters([rowFilter.read, withoutOrganization === true ? undefined : withoutOrganization])
  return { ...own, session: { ...own.session, withoutOrganization: true }, resolved: { ...own.resolved, rowFilter: { ...rowFilter, ...(read && { read }) } } }
}

/** The record with this key as the first of these accesses that may read it does, and that access. */
export const fetchFirstReadable = async (trx: Db, accesses: readonly RequestAccess[], key: (string | number)[], deleted: DeletedRows, shape: (access: RequestAccess) => Shape) => {
  for (const access of accesses) {
    const current = await fetchReadable(trx, access, key, deleted, shape(access))
    if (current) return { access, current }
  }
  return undefined
}
