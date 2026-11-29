import { APIError } from 'better-auth/api'
import type { AuthContext } from '../organizations/store'
import type { RoleSession, RoleUser } from '../roles/session-role'
import type { StoreSql } from '../store/store-sql'
import { revocationHorizon } from './revocation-reads'

type ClaimsSession = RoleSession & { id: string; userId: string; expiresAt: Date | string; impersonatedBy?: string | null }
type ClaimsUser = RoleUser & { email: string }

const ended = () => new APIError('UNAUTHORIZED', { message: 'The session ended: sign in again' })

/**
 * A session's token as the revocations need it issued: `rev` read first (`revocationHorizon`), for the user the session
 * belongs to, which never changes, then the session and its user as they are now, which its other claims are made of, so a change that commits after `rev` was read is one the
 * revocations send to the store. Answers those rows with the claims of the check: `rev`; `act` naming the staff member
 * who started a staff session as the person (RFC 8693's actor claim); and an `exp` no later than the session's own end,
 * so the token never outlives it. A session that ended, or whose user is gone, gets no token.
 */
export const revocationClaims = async ({ store, adapter }: { store: StoreSql; adapter: AuthContext['adapter'] }, given: { id: string; userId: string }, lifetimeSeconds: number, now = Date.now(), horizon = revocationHorizon) => {
  const rev = await horizon(store, given.userId)
  const session = await adapter.findOne<ClaimsSession>({ model: 'session', where: [{ field: 'id', value: given.id }] })
  if (!session || new Date(session.expiresAt).getTime() <= now) throw ended()
  const user = await adapter.findOne<ClaimsUser>({ model: 'user', where: [{ field: 'id', value: session.userId }] })
  if (!user) throw ended()
  const iat = Math.floor(now / 1000)
  const end = Math.floor(new Date(session.expiresAt).getTime() / 1000)
  const claims = { iat, exp: Math.min(iat + lifetimeSeconds, end), rev, ...(session.impersonatedBy && { act: { sub: session.impersonatedBy } }) }
  return { session, user, claims }
}
