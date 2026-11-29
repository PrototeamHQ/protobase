import type { StoreSql } from '../store/store-sql'
import { latestRevocation } from './revocation-reads'

type ClaimsSession = { id: string; userId: string; expiresAt: Date | string; impersonatedBy?: string | null }

/**
 * The claims a session's token carries for its check against the revocations: `rev`, the user's latest revocation
 * then, which only a later one refuses; `act` naming the staff member who started a staff session as the person (RFC
 * 8693's actor claim); and an `exp` no later than the session's own end, so the token never outlives it.
 */
export const revocationClaims = async (store: StoreSql, session: ClaimsSession, lifetimeSeconds: number, now = Date.now(), latest = latestRevocation) => {
  const iat = Math.floor(now / 1000)
  const end = Math.floor(new Date(session.expiresAt).getTime() / 1000)
  return {
    iat,
    exp: Math.min(iat + lifetimeSeconds, end),
    rev: await latest(store, session.userId),
    ...(session.impersonatedBy && { act: { sub: session.impersonatedBy } }),
  }
}
