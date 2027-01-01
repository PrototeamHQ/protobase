import { EncryptJWT } from 'jose'
import type { ChangeCondition } from './change-condition'

/**
 * Who a live token is for: a signed-in person in their sign-in session, which ends it, or a visitor, bound to nothing.
 * `expiresAt` is when it stops being taken.
 */
export type LiveSubject = { user: string; session: string; expiresAt: Date; organization?: string } | { anonymous: true; expiresAt: Date }

/**
 * What a live token holds besides its subject: `subs`, each table read with `where`, the read's filter on the row alone
 * as a change stream condition (none when the read keeps no row out), with `every` and its key columns `key` when it hears
 * at most once per that many milliseconds, the fields whose values a subscriber may get,
 * `snapshot`, the read's `pg_current_snapshot()`, which tells which transactions the read saw, and `access`, the access id
 * of the config code that sealed it, whose revocation `access:<id>` ends it.
 */
export type LiveRead = { subs: { resource: string; where?: ChangeCondition; every?: number; key?: string[] }[]; fields: string[]; snapshot: string; access: string }

/** The largest token sent: the response's whole header block stays under a proxy's default 4 KB buffer. */
export const maxLiveTokenBytes = 3000

/**
 * The read sealed as a JWE (`dir`, A256GCM) with the live token key, so its caller can neither read nor change the
 * conditions, which may hold keys of records they cannot see. Undefined when it is longer than `maxLiveTokenBytes`.
 */
export const sealLiveToken = async (key: Uint8Array, app: string, read: LiveRead, subject: LiveSubject, now = new Date()) => {
  const claims = { ...read, ...('session' in subject ? { sid: subject.session } : { anonymous: true }) }
  const jwt = new EncryptJWT(claims)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'JWT' })
    .setIssuer(app)
    .setIssuedAt(Math.floor(now.getTime() / 1000))
    .setExpirationTime(Math.floor(subject.expiresAt.getTime() / 1000))
  if ('user' in subject) jwt.setSubject(subject.user)
  const token = await jwt.encrypt(key)
  return token.length > maxLiveTokenBytes ? undefined : token
}
