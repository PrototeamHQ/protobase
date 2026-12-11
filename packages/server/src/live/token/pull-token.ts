import { EncryptJWT } from 'jose'

/** The session a server's own pull token names: no sign-in session has it, so no sign-out revokes the token. */
export const serverSession = 'protobase:server'

/** How long a pull token is taken: a long poll takes one each time, so a short life costs nothing. */
const lifeSeconds = 300

/**
 * The token with which the app's server pulls the keys of every change of `resources` from its changes service: sealed
 * as a live token is, with the key derived from the relay's ticket key, without conditions and with a `thin` payload.
 */
export const sealPullToken = (key: Uint8Array, app: string, resources: readonly string[], now = new Date()) => {
  const issuedAt = Math.floor(now.getTime() / 1000)
  return new EncryptJWT({ sid: serverSession, payload: 'thin', subs: resources.map((resource) => ({ resource })) })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'JWT' })
    .setIssuer(app)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + lifeSeconds)
    .encrypt(key)
}
