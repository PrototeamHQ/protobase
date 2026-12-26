import { APIError } from 'better-auth/api'
import type { JWTPayload } from 'jose'
import { isEndedSid } from './ended-sids'
import type { AuthContext } from './organizations/store'
import { deviceSignedOut, isRefusedAccount } from './platform-devices'
import { sidOf } from './session-sign-in'
import type { SignInRefusal } from './sign-in-enforcement'
import { invalidSignInToken, type IdTokenVerification } from './sign-in-token'
import { bannedNow } from './token-standing'

export const providerSessionEnded: SignInRefusal = { code: 'PROVIDER_SESSION_ENDED', message: 'The provider signed this session out; sign in there again.' }
export const signInTokenUsed: SignInRefusal = { code: 'TOKEN_USED', message: 'This sign-in token has been used already.' }

type Provider = { id: string; idToken?: IdTokenVerification | { verify: unknown } }

export const providerOf = (context: AuthContext, id: string) => (context.socialProviders as Provider[]).find((provider) => provider.id === id)

export const verificationOf = ({ idToken }: Provider) => idToken && !('verify' in idToken) ? idToken : undefined

type DeviceUser = {
  id: string; email: string; emailVerified: boolean; banned?: boolean; banExpires?: Date
  twoFactorEnabled?: boolean; role?: string; lastRole?: string; lastOrganizationId?: string
}

/**
 * The first factor for both sorts of device. Only a new link uses the address. A known subject always identifies
 * its original owner. Better Auth finishes a phone sign-in, including its second step, and an MCP device keeps
 * the decision locally while it waits for the same factor.
 */
export const acceptTokenSignIn = async (context: AuthContext, provider: string, devices: boolean, claims: JWTPayload, consume: () => Promise<boolean>) => {
  const accountId = claims.sub
  if (typeof accountId !== 'string' || !accountId || (devices && claims.purpose !== 'mcp-device' && /^mcp:[\w-]{43}$/.test(accountId))) throw new APIError('UNAUTHORIZED', invalidSignInToken)
  if (devices && await isRefusedAccount(context, provider, accountId)) throw new APIError('FORBIDDEN', deviceSignedOut)
  const sid = sidOf(claims)
  if (sid && await isEndedSid(context, provider, sid)) throw new APIError('UNAUTHORIZED', providerSessionEnded)
  if (!await consume()) throw new APIError('UNAUTHORIZED', signInTokenUsed)
  // The phone continues through Better Auth's own link and session checks, including its original errors.
  if (!devices || claims.purpose !== 'mcp-device') return
  const owner = await context.internalAdapter.findAccountOwnerByKey({ providerId: provider, accountId })
  const linking = context.options.account?.accountLinking
  const canLink = claims.email_verified === true && typeof claims.email === 'string' && linking?.enabled !== false && !linking?.disableImplicitLinking
  const found = owner ?? (canLink ? await context.internalAdapter.findUserByEmail(String(claims.email).toLowerCase()) : null)
  const user = found && 'user' in found ? found.user as DeviceUser : undefined
  if (!user?.emailVerified) throw new APIError('UNAUTHORIZED', invalidSignInToken)
  if (bannedNow(user, new Date())) throw new APIError('FORBIDDEN', invalidSignInToken)
  return { user, account: owner?.account, secondStep: user.twoFactorEnabled === true }
}
