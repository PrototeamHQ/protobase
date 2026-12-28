import type { AdminAuth } from './create-auth'
import { hostClientId } from './host-client'
import { findOrganizationByKey } from './organizations/host'
import { mayEnter, startingOrganization } from './organizations/session-organization'
import type { AuthContext } from './organizations/store'
import { maxTokenTtlSeconds } from './revocations/revocation-names'
import { userRevision } from './revocations/revocation-reads'
import { storeSqlOf } from './store/store-sql'
import { tokenClaims } from './token-claims'

export { maxTokenTtlSeconds }

export type IssueTokenOptions = {
  email: string
  /** Required when the user holds more than one role where the token works. */
  role?: string
  /** Name of the client acting for the user, carried in client_id. */
  client?: string
  /** Lifetime in seconds. Default 15 minutes, at most 24 hours. */
  ttlSeconds?: number
  /**
   * With organizations, the organization the token works in, by id or slug; refused unless the person may work in it.
   * Default: the one a new session of theirs would start in.
   */
  organization?: string
  /** Refuse a user whose email address the app's auth store has not verified. */
  verifiedOnly?: boolean
}

const defaultTtlSeconds = 15 * 60

type TokenUser = { id: string; email: string; emailVerified: boolean; role?: string | null; lastOrganizationId?: string | null; banned?: boolean }

// The organization the token works in: the one named, which the person must be able to enter, else the one a new
// session of theirs starts in.
const organizationOf = async (auth: AdminAuth, adapter: AuthContext['adapter'], user: TokenUser, organization?: string) => {
  if (organization === undefined) return startingOrganization(adapter, user)
  const found = await findOrganizationByKey(auth, organization)
  if (!(await mayEnter(adapter, user, found.id))) throw new Error(`${user.email} may not work in organization "${organization}"`)
  return found.id
}

/**
 * Mints an API and MCP bearer token for an existing user, with the app's issuer and audience and no browser
 * session. It carries the requested role or the only one held; with organizations, the claims of
 * `options.organization`, else of the organization a new session would start in, and `rev`, the user's revision, so a
 * revocation that commits after the claims were read refuses it. Host side only: there is no HTTP route for this.
 */
export const issueToken = async (auth: AdminAuth, options: IssueTokenOptions) => {
  // Two tokens for the same client issued in the same second must still have distinct MCP approvals.
  const client = options.client === undefined ? {} : { client_id: hostClientId(options.client), jti: crypto.randomUUID() }
  const ttl = options.ttlSeconds ?? defaultTtlSeconds
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > maxTokenTtlSeconds) {
    throw new Error(`Token lifetime must be between 1 second and ${maxTokenTtlSeconds} seconds (24 hours)`)
  }
  if (options.organization !== undefined && !auth.organizations) throw new Error('Organizations are off: a token cannot name an organization')
  const context = (await auth.$context) as unknown as AuthContext
  const { adapter } = context
  const email = options.email.toLowerCase()
  const found = await adapter.findOne<TokenUser>({ model: 'user', where: [{ field: 'email', value: email }] })
  if (!found) throw new Error(`No user with email ${options.email}`)
  // `rev` before the user and their memberships are read for the claims (`userRevision`).
  const rev = await userRevision(storeSqlOf(context), found.id)
  const user = await adapter.findOne<TokenUser>({ model: 'user', where: [{ field: 'id', value: found.id }] })
  if (!user || user.email.toLowerCase() !== email) throw new Error(`No user with email ${options.email}`)
  if (user.banned) throw new Error(`${options.email} is banned`)
  if (options.verifiedOnly && user.emailVerified !== true) throw new Error(`${options.email} is not verified`)
  const organizationId = auth.organizations ? await organizationOf(auth, adapter, user, options.organization) : undefined
  const claims = await tokenClaims(user, { wanted: { role: options.role }, organizationId, ...(auth.organizations && { organizations: adapter }) })
  const issuedAt = Math.floor(Date.now() / 1000)
  await auth.api.ensureSigningKey()
  const { token } = await auth.api.signJWT({
    body: { payload: { iat: issuedAt, exp: issuedAt + ttl, sub: user.id, standing: 'host', scope: 'api mcp', rev, ...client, ...claims } },
  })
  return { token, expiresAt: new Date((issuedAt + ttl) * 1000).toISOString() }
}
