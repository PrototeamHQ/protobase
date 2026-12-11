import { createHash } from 'node:crypto'
import { sql } from 'kysely'
import type { AuthContext } from './organizations/store'
import { secondStepSeconds } from './second-step-notes'
import type { SessionSignIn } from './session-sign-in'
import { clockToleranceSeconds, signInTokenSeconds } from './sign-in-token'
import { storeSqlOf } from './store/store-sql'

// Kept in Better Auth's verification table, which every store has, by a hash of what they name.
const hashed = (text: string) => createHash('sha256').update(text).digest('base64url')
const spentIdentifier = (issuer: string, jti: string) => `protobase-logout-token-${hashed(`${issuer} ${jti}`)}`
/** The note that a provider's session `sid` ended, by which a logout of it and a sign-in in it also hold it. */
export const endedIdentifier = (provider: string, sid: string) => `protobase-ended-sid-${hashed(`${provider} ${sid}`)}`

// Holds a provider's session `sid` until the transaction ends, so a logout of it and a sign-in in it never interleave.
const lockSid = (identifier: string) => sql`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${identifier}, 0))`

/**
 * How long a provider's session stays ended here after its logout: as long as a sign-in token minted just before the
 * logout could still sign in, with the provider's clock ahead and this one's behind, so one used just after is
 * refused; and as long as a token sign-in that waited for its second step could still finish it.
 */
export const endedSidSeconds = Math.max(signInTokenSeconds + 2 * clockToleranceSeconds, secondStepSeconds)

/** A verified logout token, by what it is known by once used: its issuer, `jti` and `exp`, in seconds. */
export type SpentToken = { issuer: string; jti: string; exp: number }

/**
 * Takes the logout token `token` and ends, for each of `ended`, every session here that began with a token sign-in
 * through that provider in its session `sid`, noting the `sid` as ended for `endedSidSeconds`, so a sign-in in it is
 * refused meanwhile (`isEndedSid`): all in one transaction, so a failure ends nothing and leaves the token unused, to
 * be posted again. Tells whether the token was unused: deliveries of one token wait for one another, and every one after
 * the first ends nothing. The deletes are served by `session_sign_in_sid_idx`, and the sessions' tokens end with them.
 */
export const endSids = async (context: Pick<AuthContext, 'options'>, token: SpentToken, ended: { provider: string; sid: string }[]) => {
  const store = storeSqlOf(context)
  const verification = store.table('verification')
  const v = verification.columns
  const session = store.table('session')
  const s = session.columns
  const spent = spentIdentifier(token.issuer, token.jti)
  const now = new Date()
  const note = (identifier: string, value: string, expiresAt: Date) =>
    sql`insert into ${verification} (id, ${v.identifier}, ${v.value}, ${v.expires_at}, ${v.created_at}, ${v.updated_at}) values (${store.newId}, ${identifier}, ${value}, ${expiresAt}, ${now}, ${now})`
  return store.db.transaction().execute(async (trx) => {
    await lockSid(spent).execute(trx)
    const { rows } = await sql`select 1 from ${verification} where ${v.identifier} = ${spent} limit 1`.execute(trx)
    if (rows.length > 0) return false
    await note(spent, 'used', new Date((token.exp + clockToleranceSeconds) * 1000)).execute(trx)
    for (const { provider, sid } of ended) {
      await lockSid(endedIdentifier(provider, sid)).execute(trx)
      await note(endedIdentifier(provider, sid), 'ended', new Date(now.getTime() + endedSidSeconds * 1000)).execute(trx)
      await sql`delete from ${session} where ${s.sign_in_provider} = ${provider} and ${s.sign_in_sid} = ${sid}`.execute(trx)
    }
    return true
  })
}

/**
 * Writes what the session with `token` records of its token sign-in, unless the provider signed its `sid` out not long
 * ago (`endSids`): then the session ends instead, and the answer is `false`. With a `sid`, the check and the write hold
 * the `sid` as a logout of it does, in one transaction, so a logout either waits and ends the recorded session, or has
 * committed and is seen.
 */
export const saveSessionSignIn = async (context: Pick<AuthContext, 'options'>, token: string, signIn: SessionSignIn) => {
  const store = storeSqlOf(context)
  const verification = store.table('verification')
  const v = verification.columns
  const session = store.table('session')
  const s = session.columns
  return store.db.transaction().execute(async (trx) => {
    if (signIn.signInSid) {
      const identifier = endedIdentifier(signIn.signInProvider, signIn.signInSid)
      await lockSid(identifier).execute(trx)
      const { rows } = await sql`select 1 from ${verification} where ${v.identifier} = ${identifier} and ${v.expires_at} > ${new Date()} limit 1`.execute(trx)
      if (rows.length > 0) {
        await sql`delete from ${session} where ${s.token} = ${token}`.execute(trx)
        return false
      }
    }
    await sql`update ${session} set ${s.sign_in_provider} = ${signIn.signInProvider}, ${s.sign_in_sid} = ${signIn.signInSid ?? null}, ${s.device_name} = ${signIn.deviceName ?? null} where ${s.token} = ${token}`.execute(trx)
    return true
  })
}

/** Whether the provider signed its session `sid` out not long ago (`endSids`). */
export const isEndedSid = async ({ internalAdapter }: { internalAdapter: Pick<AuthContext['internalAdapter'], 'findVerificationValue'> }, provider: string, sid: string) => {
  const note = await internalAdapter.findVerificationValue(endedIdentifier(provider, sid))
  return Boolean(note && note.expiresAt > new Date())
}
