import type { BetterAuthOptions, BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthEndpoint, sensitiveSessionMiddleware } from 'better-auth/api'
import { sql } from 'kysely'
import * as z from 'zod'
import type { AuthContext } from '../organizations/store'
import { connectionToken, connectionTokenPrefix } from '../session-credentials'
import { storeSqlOf, type StoreSql } from '../store/store-sql'

// Only the private consent reference and the server-side session know the random connection key.
export const sessionJoin = (store: StoreSql) => {
  const c = store.table('oauth_consent').columns
  const s = store.table('session').columns
  return sql`s.${s.user_id} = c.${c.user_id} and s.${s.token} = ${connectionTokenPrefix} || substring(c.${c.reference_id} from '^connection=([^&]+)&binding=')`
}

/** A change of client credentials or redirect addresses invalidates the client's consents. */
export const endClientSessions = async (context: Pick<AuthContext, 'options'>, clientId: string) => {
  const store = storeSqlOf(context)
  const consent = store.table('oauth_consent')
  await sql`delete from ${store.table('session')} s using ${consent} c
    where c.${consent.columns.client_id} = ${clientId} and ${sessionJoin(store)}`.execute(store.db)
}

const ended = () => new APIError('BAD_REQUEST', { error: 'invalid_grant', error_description: 'The connection ended.' })

type Approval = { userId: string; clientId: string; referenceId: string; resource: string }

// The provider has already saved the consent. Serialize replacements for this person. A concurrent
// disconnect or Allow can remove this consent too, in which case we must discard the new session.
const replaceConnection = async (context: AuthContext, { userId, clientId, resource, referenceId }: Approval) => {
  const store = storeSqlOf(context)
  const consent = store.table('oauth_consent')
  const c = consent.columns
  await store.db.transaction().execute(async (trx) => {
    await sql`select id from ${store.table('user')} where id = ${userId} for no key update`.execute(trx)
    const owner = sql`${c.client_id} = ${clientId} and ${c.user_id} = ${userId}`
    const { rows } = await sql`select id from ${consent} where ${owner} and ${c.reference_id} = ${referenceId} for update`.execute(trx)
    if (!rows.length) throw ended()
    await sql`with replaced as (
      delete from ${consent} where ${owner} and ${c.resources} = ${JSON.stringify([resource])}::jsonb
        and ${c.reference_id} like 'connection=%' and ${c.reference_id} <> ${referenceId}
      returning ${c.user_id}, ${c.reference_id}
    ) delete from ${store.table('session')} s using replaced c where ${sessionJoin(store)}`.execute(trx)
  })
}

// Consent re-enters authorize. Bind its code to a separate, non-login session at the provider's
// verification write. The session expires with the code until the client redeems it.
const verification: NonNullable<BetterAuthOptions['databaseHooks']>['verification'] = {
  create: {
    before: async (verification, ctx) => {
      if (ctx?.path !== '/oauth2/authorize') return
      const code = JSON.parse(verification.value)
      if (code.type !== 'authorization_code' || !code.referenceId) return
      const { userId, referenceId } = code
      const clientId = code.query.client_id
      const revision = new URLSearchParams(referenceId).get('connection')
      if (!revision || !userId || !clientId || code.resource?.length !== 1) throw ended()
      const { adapter, internalAdapter } = ctx.context
      const client = await adapter.findOne<{ name?: string }>({ model: 'oauthClient', where: [{ field: 'clientId', value: clientId }] })
      if (!client) throw ended()
      const session = await internalAdapter.createSession(userId, false, {
        token: connectionToken(revision), deviceName: client.name?.trim() || clientId, expiresAt: verification.expiresAt, userAgent: null, ipAddress: null,
      }, true)
      if (!session) throw ended()
      try {
        await replaceConnection(ctx.context, { clientId, userId, referenceId, resource: code.resource[0] })
      } catch (error) {
        await internalAdapter.deleteSession(session.token)
        throw error
      }
      return { data: { value: JSON.stringify({ ...code, sessionId: session.id }) } }
    },
  },
}

export const connectionSessions = () => ({
  id: 'protobase-connection-sessions',
  init: () => ({ options: { databaseHooks: { verification } } }),
  endpoints: {
    endConnectionSession: createAuthEndpoint('/account/end-connection', {
      method: 'POST', use: [sensitiveSessionMiddleware], body: z.object({ id: z.string().min(1) }),
    }, async (ctx) => {
      await ctx.context.adapter.deleteMany({ model: 'session', where: [
        { field: 'id', value: ctx.body.id }, { field: 'userId', value: ctx.context.session.user.id },
        { field: 'token', operator: 'starts_with', value: connectionTokenPrefix },
      ] })
      return ctx.json({ status: true })
    }),
  },
}) satisfies BetterAuthPlugin

/** On code exchange use the provider's clock for its code deadline. On use, one conditional
 * update applies the session rule, including when a concurrent sign-out or renewal won. */
export const extendConnection = async (context: Pick<AuthContext, 'options' | 'sessionConfig'>, sessionId: string, userId: string, redeem = false) => {
  const store = storeSqlOf(context)
  const session = store.table('session')
  const s = session.columns
  const { expiresIn, updateAge } = context.sessionConfig
  const now = redeem ? sql`${new Date()}::timestamptz` : sql`statement_timestamp()`
  const result = await sql`update ${session} s set ${s.expires_at} = ${now} + ${expiresIn} * interval '1 second', ${s.updated_at} = ${now}
    where s.id = ${sessionId} and s.${s.user_id} = ${userId} and s.${s.token} like ${connectionTokenPrefix + '%'} and s.${s.impersonated_by} is null
      and s.${s.expires_at} > ${redeem ? now : sql`clock_timestamp()`}
      and s.${s.expires_at} <= ${now} + ${expiresIn - updateAge} * interval '1 second'`.execute(store.db)
  if (redeem && !result.numAffectedRows) throw ended()
}
