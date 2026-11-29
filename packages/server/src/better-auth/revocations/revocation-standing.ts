import type { JWTPayload } from 'jose'
import type { Session } from '../../types'
import { organizationRoleOf, type AuthContext, type OrganizationRole } from '../organizations/store'
import { strongSignInAt } from '../strong-sign-ins'
import type { TokenClaims } from '../token-standing'
import type { RevocationList } from './revocation-list'

/**
 * Whether a token stands against this instance's copy of the token revocations, reading nothing of the store. Answers what
 * `checkTokenStanding` answers, from the token's claims: the sign-in of its session, a staff member's when `act`
 * names one, whose own one reads when it last proved a strong sign-in only when asked; and its organization role, the
 * `org_role` a member's token carries. `undefined` when the revocations cannot tell, for a token without `rev`, while the
 * user table has no trigger that writes them, or once its session or user has an entry it may predate: the store has
 * to, and refuses it with a 401 when the change came after it, so the client asks its session for a new token.
 */
export const revocationStanding = async (revocations: RevocationList, context: AuthContext, payload: JWTPayload, claims: TokenClaims, organizations: boolean): Promise<{ signIn: Session['signIn']; organizationRole?: OrganizationRole } | undefined> => {
  if (typeof payload.rev !== 'number') return
  const standing = await revocations.standing({ userId: claims.userId, ...(claims.sessionId !== undefined && { sessionId: claims.sessionId }), rev: payload.rev })
  if (standing === 'untracked') return
  const organizationRole = organizations && typeof payload.org_role === 'string' ? organizationRoleOf({ role: payload.org_role }) : undefined
  const role = organizationRole && { organizationRole }
  const { sessionId } = claims
  if (sessionId === undefined) return { signIn: undefined, ...role }
  if (payload.act !== undefined) return { signIn: { session: sessionId, staff: true }, ...role }
  return { signIn: { session: sessionId, staff: false, strongAt: () => strongSignInAt(context.internalAdapter, sessionId) }, ...role }
}
