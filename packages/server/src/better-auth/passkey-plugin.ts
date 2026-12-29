import { passkey, PASSKEY_ERROR_CODES } from '@better-auth/passkey'
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthEndpoint, getSessionFromCtx } from 'better-auth/api'
import { setSessionCookie } from 'better-auth/cookies'
import { sql } from 'kysely'
import * as z from 'zod'
import type { AuthContext } from './organizations/store'
import type { BetterAuthNames } from './names/better-auth-names'
import { challengeSeconds, passkeyCeremony, type PasskeyPluginOptions, type StoredPasskey } from './passkey-ceremony'
import { storeSqlOf } from './store/store-sql'

// The passkey plugin's own names, so its registration and these endpoints share the challenge.
const challengeCookie = 'better-auth-passkey'

/**
 * Better Auth's passkeys, with an RP ID kept per passkey. New passkeys are made for the passkey domain; each keeps the
 * RP ID it was made with, so changing the passkey domain breaks none. A sign-in asks the browser for passkeys of one RP
 * ID, `?rpId=` or the passkey domain, and checks the passkey it gets against its own. On an app with several origins,
 * browsers let each origin use the passkeys of the others through `/.well-known/webauthn` (Related Origin Requests).
 * Adding a passkey and signing in with one both accept only an answer that names one of the app's own origins.
 */
export const passkeyPlugin = ({ names, ...options }: PasskeyPluginOptions & { names: BetterAuthNames }) => {
  const { domain, formerDomain, origins } = options
  const base = passkey({ schema: names.schema('passkey'), rpID: domain, origin: origins })
  const ceremony = passkeyCeremony(options)

  /** `GET /passkey/generate-authenticate-options?rpId=`: what the browser needs to ask for a passkey of that RP ID. */
  const generatePasskeyAuthenticationOptions = createAuthEndpoint(
    '/passkey/generate-authenticate-options',
    { method: 'GET', query: z.object({ rpId: z.string().optional() }).optional() },
    async (ctx) => {
      const rpID = ceremony.domainFor(ctx.query?.rpId)
      const session = await getSessionFromCtx(ctx)
      // Every passkey of the person for that RP ID, of which Better Auth's adapter would read 100. Those made before
      // passkeys kept their RP ID are the former domain's.
      const passkeysOf = async (userId: string) => {
        const store = storeSqlOf(ctx.context as unknown as AuthContext)
        const passkey = store.table('passkey')
        const { credential_id, transports, user_id, rp_id } = passkey.columns
        const { rows } = await sql<Pick<StoredPasskey, 'credentialID' | 'transports'>>`select ${credential_id} as "credentialID", ${transports} as transports from ${passkey}
          where ${user_id} = ${userId} and (${rp_id} = ${rpID}${rpID === formerDomain ? sql` or ${rp_id} is null` : sql``})`.execute(store.db)
        return rows
      }
      const asked = await ceremony.ask(ctx.context as unknown as AuthContext, rpID, session ? { userId: session.user.id, passkeys: await passkeysOf(session.user.id) } : {})
      const cookie = ctx.context.createAuthCookie(challengeCookie)
      await ctx.setSignedCookie(cookie.name, asked.token, ctx.context.secret, { ...cookie.attributes, maxAge: challengeSeconds })
      return ctx.json(asked.options)
    },
  )

  /** `POST /passkey/verify-authentication`: checks the browser's answer against the passkey's own RP ID and signs in. */
  const verifyPasskeyAuthentication = createAuthEndpoint(
    '/passkey/verify-authentication',
    { method: 'POST', body: z.object({ response: z.record(z.any(), z.any()) }) },
    async (ctx) => {
      const cookie = ctx.context.createAuthCookie(challengeCookie)
      const token = await ctx.getSignedCookie(cookie.name, ctx.context.secret)
      if (!token) throw new APIError('BAD_REQUEST', PASSKEY_ERROR_CODES.CHALLENGE_NOT_FOUND)
      const stored = await ceremony.check(ctx.context as unknown as AuthContext, token, ctx.body.response)
      const session = await ctx.context.internalAdapter.createSession(stored.userId)
      if (!session) throw new APIError('INTERNAL_SERVER_ERROR', PASSKEY_ERROR_CODES.UNABLE_TO_CREATE_SESSION)
      const user = await ctx.context.internalAdapter.findUserById(stored.userId)
      if (!user) throw new APIError('INTERNAL_SERVER_ERROR', PASSKEY_ERROR_CODES.USER_NOT_FOUND)
      await setSessionCookie(ctx, { session, user })
      return ctx.json({ session, user })
    },
  )

  return {
    ...base,
    endpoints: { ...base.endpoints, generatePasskeyAuthenticationOptions, verifyPasskeyAuthentication },
    // A new passkey keeps the passkey domain it was made for. A copy, since the plugin's schema is shared by every instance.
    schema: {
      passkey: { ...base.schema.passkey, fields: { ...base.schema.passkey.fields, rpID: { ...names.fields('passkey', ['rpID']).rpID!, defaultValue: () => domain } } },
    },
  } satisfies BetterAuthPlugin
}
