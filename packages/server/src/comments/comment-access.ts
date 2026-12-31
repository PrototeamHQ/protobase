import type { Db } from '@protobase/query'
import { anonymousUserId } from '../anonymous'
import type { Deps } from '../deps'
import { forbidden, notFound } from '../problem'
import { fetchReadable } from '../fetch-readable'
import { recordAccesses } from '../record-access'
import type { Entry } from '../registry'
import { requestAccess, requireOperation, type RequestAccess } from '../request-access'
import type { DeletedRows } from '../sql-parts'
import type { Session } from '../types'

/** The caller's access to a resource with comments, who must be allowed to read it; a resource without is a 404. */
export const commentAccess = async (deps: Deps, entry: Entry, session: Session) => {
  if (!entry.model.comments) throw notFound(`${entry.name} takes no comments`)
  const access = await requestAccess(deps, entry, session)
  requireOperation(access, 'read')
  return access
}

/** The accesses a record's comments are read with (`recordAccesses`), for a caller who must be allowed to read the resource. */
export const commentAccesses = async (deps: Deps, entry: Entry, session: Session) => {
  if (!entry.model.comments) throw notFound(`${entry.name} takes no comments`)
  const accesses = await recordAccesses(deps, entry, session)
  requireOperation(accesses[0], 'read')
  return accesses
}

/** Writing a comment, or looking for someone to mention, takes a signed-in user: a visitor is no author. */
export const requireSignedIn = (session: Session) => {
  if (session.anonymous || session.user.id === anonymousUserId) throw forbidden('comment-needs-user', 'Sign in to comment')
}

/** What a comment reads of its record: its key, with `fields` besides. */
export const recordKeyShape = (access: RequestAccess, fields: readonly string[] = []) => {
  const names = [...new Set([...access.full.primaryKey, ...fields])]
  return { fields: names.map((name) => access.full.fields[name]!) }
}

/** The record with this key when `access` may read it (tenant, row filter and record-level rule), with `fields` besides its key. */
export const readableRecord = (trx: Db, access: RequestAccess, key: (string | number)[], deleted: DeletedRows, fields: readonly string[] = []) =>
  fetchReadable(trx, access, key, deleted, recordKeyShape(access, fields))

/**
 * The sessions these users act with now, in the caller's tenant, built as a subscription's is (see `subscriberSession`);
 * none for one who holds no role there, or when the project has no auth to ask.
 */
export const userSessions = async (deps: Deps, caller: Session, ids: readonly string[]) => {
  if (ids.length === 0) return []
  const viewer = String(caller.user.id)
  const people = deps.appPeople && await deps.appPeople.available() ? deps.appPeople : undefined
  const audience = people && new Set(await people.eligible([viewer, ...ids]))
  return Promise.all(
    ids.map(async (id): Promise<{ id: string; session?: Session }> => {
      if (audience && (!audience.has(viewer) || !audience.has(id))) return { id }
      const users = deps.comments?.users
      const roles = users ? await users.roles({ id, ...(caller.tenant !== undefined && { tenant: caller.tenant }) }) : []
      if (roles.length === 0) return { id }
      return { id, session: { user: { id, roles }, ...(caller.tenant !== undefined && { tenant: caller.tenant, organization: { id: caller.tenant } }) } }
    }),
  )
}

/** Whether the user of `session` may read the record: the same operation, tenant, row filter and record-level rule as a get. */
export const mayRead = async (trx: Db, deps: Deps, entry: Entry, session: Session | undefined, key: (string | number)[]) => {
  if (!session) return false
  const access = await requestAccess(deps, entry, session)
  if (!access.resolved.operations.read) return false
  return (await readableRecord(trx, access, key, 'hide')) !== undefined
}
