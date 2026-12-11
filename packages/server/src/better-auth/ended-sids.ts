import { createHash } from 'node:crypto'
import { sql } from 'kysely'
import type { AuthContext } from './organizations/store'
import { clockToleranceSeconds, signInTokenSeconds } from './sign-in-token'
import { storeSqlOf } from './store/store-sql'

type Stores = Pick<AuthContext, 'options' | 'adapter'> & { internalAdapter: Pick<AuthContext['internalAdapter'], 'createVerificationValue' | 'findVerificationValue'> }

// Kept in Better Auth's verification table, which every store has, by a hash of what they name.
const hashed = (text: string) => createHash('sha256').update(text).digest('base64url')
const spentIdentifier = (issuer: string, jti: string) => `protobase-logout-token-${hashed(`${issuer} ${jti}`)}`
const endedIdentifier = (provider: string, sid: string) => `protobase-ended-sid-${hashed(`${provider} ${sid}`)}`

/**
 * How long a provider's session stays ended here after its logout: as long as an ID token minted just before the
 * logout could still sign in, so one used just after is refused.
 */
export const endedSidSeconds = signInTokenSeconds + clockToleranceSeconds

/**
 * Records that the logout token `jti` of `issuer` was used, until it expires (`exp`, in seconds), and tells whether
 * this is its first use. Two uses at once both record theirs, so both count as a second use and neither ends anything.
 */
export const spendLogoutToken = async ({ adapter, internalAdapter }: Stores, { issuer, jti, exp }: { issuer: string; jti: string; exp: number }) => {
  const identifier = spentIdentifier(issuer, jti)
  await internalAdapter.createVerificationValue({ identifier, value: 'used', expiresAt: new Date((exp + clockToleranceSeconds) * 1000) })
  return (await adapter.count({ model: 'verification', where: [{ field: 'identifier', value: identifier }] })) === 1
}

/**
 * Ends every session here that began with a token sign-in through `provider` in its session `sid`, in one statement
 * that `session_sign_in_sid_idx` serves, and notes `sid` as ended for `endedSidSeconds`, so a sign-in token of that
 * session is refused meanwhile (`isEndedSid`). Its tokens end with the sessions, as with any ended session.
 */
export const endSid = async (stores: Stores, provider: string, sid: string) => {
  await stores.internalAdapter.createVerificationValue({ identifier: endedIdentifier(provider, sid), value: 'ended', expiresAt: new Date(Date.now() + endedSidSeconds * 1000) })
  const store = storeSqlOf(stores)
  const session = store.table('session')
  const s = session.columns
  await sql`delete from ${session} where ${s.sign_in_provider} = ${provider} and ${s.sign_in_sid} = ${sid}`.execute(store.db)
}

/** Whether the provider signed its session `sid` out not long ago (`endSid`). */
export const isEndedSid = async ({ internalAdapter }: Pick<Stores, 'internalAdapter'>, provider: string, sid: string) => {
  const note = await internalAdapter.findVerificationValue(endedIdentifier(provider, sid))
  return Boolean(note && note.expiresAt > new Date())
}
