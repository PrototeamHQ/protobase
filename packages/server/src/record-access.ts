import type { Db } from '@protobase/query'
import type { Deps } from './deps'
import { fetchReadable } from './fetch-readable'
import { everyOrganizationAccess } from './read-scope'
import type { Shape } from './records'
import type { Entry } from './registry'
import { requestAccess, type RequestAccess } from './request-access'
import type { DeletedRows } from './sql-parts'
import type { Session } from './types'

/**
 * The accesses one record is read with, in turn: the caller's in the organization the session works in, then, for a role
 * that reads every organization, theirs on the records of none. A record of another organization is read in that one.
 */
export const recordAccesses = async (deps: Deps, entry: Entry, session: Session): Promise<[RequestAccess, ...RequestAccess[]]> => {
  const own = await requestAccess(deps, entry, session)
  const every = await everyOrganizationAccess(own)
  if (!every) return [own]
  return session.tenant === undefined ? [every] : [own, every]
}

/** The record with this key as the first of these accesses that may read it does, and that access. */
export const fetchFirstReadable = async (trx: Db, accesses: readonly RequestAccess[], key: (string | number)[], deleted: DeletedRows, shape: (access: RequestAccess) => Shape) => {
  for (const access of accesses) {
    const current = await fetchReadable(trx, access, key, deleted, shape(access))
    if (current) return { access, current }
  }
  return undefined
}
