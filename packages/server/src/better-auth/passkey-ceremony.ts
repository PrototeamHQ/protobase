import { PASSKEY_ERROR_CODES } from '@better-auth/passkey'
import type { AuthenticationResponseJSON } from '@simplewebauthn/server'
import { APIError } from 'better-auth/api'
import { generateRandomString } from 'better-auth/crypto'
import type { AuthContext } from './organizations/store'
import { generateAuthenticationOptions, verifyAuthenticationResponse } from './webauthn'

export type PasskeyPluginOptions = {
  /** The RP ID of new passkeys (see `resolvePasskeyDomain`). */
  domain: string
  /** Every RP ID a passkey of the app can have: the host names of its origins. */
  hosts: string[]
  /** The RP ID of a passkey made before passkeys kept theirs: the host of `baseURL`, which they all had then. */
  formerDomain: string
  /**
   * The only origins a passkey's answer may name, exactly (`appOrigins`): never the request's `Origin` header, which
   * may be any trusted origin, such as a dev tunnel in `trustedOrigins`.
   */
  origins: string[]
}

export type StoredPasskey = { id: string; userId: string; credentialID: string; publicKey: string; counter: number; transports?: string | null; rpID?: string | null }

type AllowedPasskey = Pick<StoredPasskey, 'credentialID' | 'transports'>

export const challengeSeconds = 300

const unknownDomain = { code: 'UNKNOWN_PASSKEY_DOMAIN', message: 'This app has no passkeys for that domain.' }

const decodeBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0))

/** Asking a browser for a passkey, and checking the one it answers with against its own RP ID, without signing anyone in. */
export const passkeyCeremony = ({ domain, hosts, formerDomain, origins }: PasskeyPluginOptions) => ({
  /** The RP ID to ask for: `asked`, one of the app's hosts, or the passkey domain. */
  domainFor: (asked: string | undefined) => {
    const rpID = asked?.toLowerCase() ?? domain
    if (!hosts.includes(rpID)) throw new APIError('BAD_REQUEST', unknownDomain)
    return rpID
  },

  /**
   * What the browser needs to ask for a passkey of `rpID`, and the token its answer is checked with, which works once.
   * A `token` given, which the browser never sees, takes the place of the one before it. With `userVerified` only a
   * passkey whose authenticator checks who holds it answers, by fingerprint, face or PIN.
   */
  ask: async ({ internalAdapter }: AuthContext, rpID: string, { userId = '', passkeys = [], token = generateRandomString(32), userVerified = false }: { userId?: string; passkeys?: AllowedPasskey[]; token?: string; userVerified?: boolean } = {}) => {
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: userVerified ? 'required' : 'preferred',
      ...(passkeys.length > 0 && { allowCredentials: passkeys.map((stored) => ({ id: stored.credentialID, ...(stored.transports && { transports: stored.transports.split(',') as never }) })) }),
    })
    await internalAdapter.createVerificationValue({
      identifier: token,
      value: JSON.stringify({ type: 'authentication', expectedChallenge: options.challenge, userData: { id: userId } }),
      expiresAt: new Date(Date.now() + challengeSeconds * 1000),
    })
    return { options, token }
  },

  /** The passkey that rightly answered what `token` stands for, whoever's it is. */
  check: async ({ adapter, internalAdapter, logger }: AuthContext, token: string, answer: unknown, { userVerified = false }: { userVerified?: boolean } = {}) => {
    const response = answer as AuthenticationResponseJSON
    const challenge = await internalAdapter.consumeVerificationValue(token)
    if (!challenge) throw new APIError('BAD_REQUEST', PASSKEY_ERROR_CODES.CHALLENGE_NOT_FOUND)
    const { type, expectedChallenge } = JSON.parse(challenge.value) as { type: string; expectedChallenge: string }
    if (type !== 'authentication') throw new APIError('BAD_REQUEST', PASSKEY_ERROR_CODES.CHALLENGE_NOT_FOUND)
    const stored = await adapter.findOne<StoredPasskey>({ model: 'passkey', where: [{ field: 'credentialID', value: response.id }] })
    if (!stored) throw new APIError('UNAUTHORIZED', PASSKEY_ERROR_CODES.PASSKEY_NOT_FOUND)

    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: origins,
      expectedRPID: stored.rpID ?? formerDomain,
      credential: { id: stored.credentialID, publicKey: decodeBase64(stored.publicKey), counter: stored.counter, ...(stored.transports && { transports: stored.transports.split(',') as never }) },
      requireUserVerification: userVerified,
    }).catch((error: unknown) => {
      // An answer that does not match (origin, RP ID, challenge or signature) is a failed sign-in, not a server error.
      logger.error('Failed to verify the passkey', error)
      return undefined
    })
    if (!verification?.verified) throw new APIError('UNAUTHORIZED', PASSKEY_ERROR_CODES.AUTHENTICATION_FAILED)
    await adapter.update({ model: 'passkey', where: [{ field: 'id', value: stored.id }], update: { counter: verification.authenticationInfo.newCounter } })
    return stored
  },
})

export type PasskeyCeremony = ReturnType<typeof passkeyCeremony>
