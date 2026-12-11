import type { JWTPayload } from 'jose'
import type { AuthContext } from './organizations/store'
import { secondStepNote } from './second-step-notes'

/** The claims of an ID token that name the provider's own session and the device it signed in on. */
export const sidClaim = 'sid'
export const deviceNameClaim = 'device_name'

/**
 * What a session that began with a token sign-in records of it: the provider, the provider's session id (`sid`) and the
 * device's name, each only when the token states it, so a provider that names neither leaves them null.
 */
export type SessionSignIn = { signInProvider: string; signInSid?: string; deviceName?: string }

/** The token's `sid` as it states it, which its logout names again; none when it is not text or is empty. */
export const sidOf = (claims: JWTPayload) => (typeof claims[sidClaim] === 'string' && claims[sidClaim] !== '' ? claims[sidClaim] : undefined)

// The device's name, without the space around it, or none when it is not text or is blank.
const deviceNameOf = (claims: JWTPayload) => {
  const value = claims[deviceNameClaim]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/** What a session records of a token sign-in with `provider` whose verified claims are `claims`. */
export const sessionSignIn = (provider: string, claims: JWTPayload): SessionSignIn => {
  const sid = sidOf(claims)
  const deviceName = deviceNameOf(claims)
  return { signInProvider: provider, ...(sid && { signInSid: sid }), ...(deviceName && { deviceName }) }
}

/** Writes what the session with `token` records of its token sign-in. */
export const saveSessionSignIn = async ({ internalAdapter }: Pick<AuthContext, 'internalAdapter'>, token: string, signIn: SessionSignIn) => {
  await internalAdapter.updateSession(token, signIn)
}

/** A token sign-in that waits for its second step, until the step is taken and its session starts. */
export const pendingSignIn = secondStepNote<SessionSignIn>('protobase-token-sign-in-second-step-')
