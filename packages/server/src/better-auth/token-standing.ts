import type { JWTPayload } from 'jose'
import { unauthorized } from '../problem'
import type { Session } from '../types'
import { effectiveRoles, globalRoles } from './organizations/app-roles'
import { noGlobalRole } from './organizations/role-definitions'
import { findMember, findOrganization, organizationRoleOf, type AuthContext, type OrganizationRole } from './organizations/store'
import { parseRoles } from './parse-roles'
import { isStaffSession } from './staff-checks'
import { strongSignInAt } from './strong-sign-ins'

type StandingUser = { id: string; role?: string | null; banned?: boolean | null; banExpires?: Date | null }
type StandingSession = { userId: string; expiresAt: Date; impersonatedBy?: string | null }

/**
 * The sign-in a session row stands for: staff started it when the admin plugin's `impersonatedBy` names someone. A row
 * read without that field gives `undefined`, so a caller who cannot be told apart from staff is never taken for the user.
 */
export const signInOf = (session: StandingSession, id: string) =>
  'impersonatedBy' in session && session.impersonatedBy !== undefined ? { session: id, staff: isStaffSession(session) } : undefined

/** What a verified token claims: its user, its session (`sid`, absent on tokens from `issueToken`), roles and organization. */
export type TokenClaims = { userId: string; sessionId?: string; roles: readonly string[]; organizationId?: string }

export const tokenClaims = (payload: JWTPayload, roles: readonly string[], tenant: unknown): TokenClaims => ({
  userId: payload.sub!,
  ...(typeof payload.sid === 'string' && { sessionId: payload.sid }),
  roles: roles.filter((role) => role !== noGlobalRole),
  ...(typeof tenant === 'string' && { organizationId: tenant }),
})

/** The 401 of a token that no longer stands, so the client asks its session for a new one. */
export const revoked = () => unauthorized('The bearer token was revoked: get a new one')

/** Whether the user's ban stands at `now`: it has no end, or its end is still to come. */
export const bannedNow = (user: Pick<StandingUser, 'banned' | 'banExpires'>, now: Date) => Boolean(user.banned) && (!user.banExpires || user.banExpires > now)

// The roles the user holds where the token works: globally, and in its organization as a member, with their
// organization role there; `undefined` when they may no longer work in that organization at all. While organizations
// are off after being on, that is the pinned one, `pin`, where they must still be a member. `membership` is the id of
// their membership there, which another one after being removed does not have.
export const heldWhere = async ({ adapter }: AuthContext, user: StandingUser, organizations: boolean, organizationId?: string, pin?: string): Promise<{ roles: string[]; organizationRole?: OrganizationRole; membership?: string } | undefined> => {
  if (!organizations) {
    if (pin === undefined) return { roles: parseRoles(user.role) }
    const pinned = await findMember(adapter, { organizationId: pin, userId: user.id })
    return pinned && { roles: parseRoles(user.role), membership: pinned.id }
  }
  const global = globalRoles(user.role)
  if (!organizationId) return { roles: global }
  const member = await findMember(adapter, { organizationId, userId: user.id })
  if (member) return { roles: effectiveRoles(global, member.appRoles), organizationRole: organizationRoleOf(member), membership: member.id }
  return global.length > 0 && (await findOrganization(adapter, organizationId)) !== null ? { roles: global } : undefined
}

/**
 * Whether a token's user still stands, read from the store: they exist and are not banned, and each role the token
 * carries is one they still hold where it works. The part of `checkTokenStanding` an MCP access token gets, whose
 * grant outlives the browser session that made it. Answers their organization role where the token works, as the
 * store holds it now, `undefined` for someone who is no member there. With organizations off after being on, `pin` is
 * the pinned organization, and someone who is no member of it no longer stands.
 */
export const checkUserStanding = async (context: AuthContext, claims: Omit<TokenClaims, 'sessionId'>, organizations: boolean, now = new Date(), pin?: string) => {
  const user = await context.adapter.findOne<StandingUser>({ model: 'user', where: [{ field: 'id', value: claims.userId }] })
  if (!user || bannedNow(user, now)) throw revoked()
  const held = await heldWhere(context, user, organizations, claims.organizationId, pin)
  if (!held || claims.roles.some((role) => !held.roles.includes(role))) throw revoked()
  return held.organizationRole
}

/**
 * Whether a token still stands, read from the store on every request: its session is not signed out or expired, and
 * its user still stands (`checkUserStanding`). A token that fails is a 401, so the client asks its session for a new
 * one, which carries the roles as they are now or is refused. Answers the sign-in the token's session stands for
 * (`signInOf`), `undefined` for a token without one; the user's own one also reads, when asked, when it last proved a
 * passkey or a second step (`strongSignInAt`). Answers it with the user's organization role where the token works
 * (`checkUserStanding`), a member of `pin` while organizations are off after being on.
 */
export const checkTokenStanding = async (context: AuthContext, claims: TokenClaims, organizations: boolean, now = new Date(), pin?: string): Promise<{ signIn: Session['signIn']; organizationRole?: OrganizationRole }> => {
  const session = claims.sessionId === undefined ? undefined : await context.adapter.findOne<StandingSession>({ model: 'session', where: [{ field: 'id', value: claims.sessionId }] })
  if (claims.sessionId !== undefined && (!session || session.userId !== claims.userId || session.expiresAt <= now)) throw revoked()
  const organizationRole = await checkUserStanding(context, claims, organizations, now, pin)
  const signIn = session ? signInOf(session, claims.sessionId!) : undefined
  if (!signIn || signIn.staff) return { signIn, ...(organizationRole && { organizationRole }) }
  return { signIn: { ...signIn, strongAt: () => strongSignInAt(context.internalAdapter, claims.sessionId!) }, ...(organizationRole && { organizationRole }) }
}
