import { defineRequestState } from '@better-auth/core/context'
import type { BetterAuthOptions, BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { sql } from 'kysely'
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

type Approval = { userId: string; clientId: string; referenceId: string; sessionId: string }

// The provider has already saved the consent. An account recovery that ran since the browser
// check must win. Otherwise its session deletion waits here and its cleanup sees the consent.
const approveConnection = async (context: AuthContext, { userId, clientId, referenceId, sessionId }: Approval) => {
  const store = storeSqlOf(context)
  const consent = store.table('oauth_consent')
  const c = consent.columns
  const browser = store.table('session')
  const b = browser.columns
  const user = store.table('user')
  return store.db.transaction().execute(async (trx) => {
    await sql`select id from ${user} where id = ${userId} for no key update`.execute(trx)
    const { rows: [locked] } = await sql<{ id: string; deadline: Date }>`select c.id, b.${b.expires_at} as deadline from ${browser} b join ${consent} c on c.${c.user_id} = b.${b.user_id}
      where b.id = ${sessionId} and b.${b.user_id} = ${userId} and b.${b.impersonated_by} is null
        and b.${b.token} not like ${connectionTokenPrefix + '%'}
        and c.${c.client_id} = ${clientId} and c.${c.reference_id} = ${referenceId} for update of b, c`.execute(trx)
    if (!locked || locked.deadline <= new Date()) throw ended()
    return locked.id
  })
}

// The outer consent call and the nested authorize call share this request alone.
const approvedId = defineRequestState<string | undefined>(() => undefined)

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
      if (!revision || !userId || !clientId || !code.sessionId || code.resource?.length !== 1) throw ended()
      const { adapter, internalAdapter } = ctx.context
      const client = await adapter.findOne<{ name?: string }>({ model: 'oauthClient', where: [{ field: 'clientId', value: clientId }] })
      if (!client) throw ended()
      const token = connectionToken(revision)
      try {
        const session = await internalAdapter.createSession(userId, false, {
          token, deviceName: client.name?.trim() || clientId, expiresAt: verification.expiresAt, userAgent: null, ipAddress: null,
        }, true)
        if (!session) throw ended()
        const id = await approveConnection(ctx.context, { clientId, userId, referenceId, sessionId: code.sessionId })
        await approvedId.set(id)
        return { data: { value: JSON.stringify({ ...code, sessionId: session.id }) } }
      } catch (error) {
        // A ban can also prevent session creation after the provider has written the consent.
        // Delete directly because a session credential lookup deliberately skips these rows.
        await adapter.deleteMany({ model: 'session', where: [{ field: 'token', value: token }, { field: 'userId', value: userId }] })
        await adapter.deleteMany({ model: 'oauthConsent', where: [
          { field: 'userId', value: userId }, { field: 'clientId', value: clientId }, { field: 'referenceId', value: referenceId },
        ] })
        throw error
      }
    },
  },
}

export const connectionSessions = () => ({
  id: 'protobase-connection-sessions',
  init: () => ({ options: { databaseHooks: { verification } } }),
  hooks: {
    after: [{
      matcher: (ctx) => ctx.path === '/oauth2/consent' && ctx.method === 'POST' && ctx.body?.accept === true,
      handler: createAuthMiddleware(async (ctx) => {
        const id = await approvedId.get()
        const answer = ctx.context.returned
        if (!id || !answer || typeof answer !== 'object' || !('url' in answer) || typeof answer.url !== 'string') return
        if (new URL(answer.url, ctx.context.baseURL).searchParams.get('code')) return ctx.json({ ...answer, consent_id: id })
      }),
    }],
  },
}) satisfies BetterAuthPlugin

type SessionContext = Pick<AuthContext, 'options' | 'sessionConfig'>

/** Only a redeemed code replaces an existing connection. Serialize redemptions per person,
 * recheck the new grant under lock, then extend it and remove its predecessors together. */
export const redeemConnection = async (context: SessionContext, approval: Approval & { resource: string }) => {
  const { userId, clientId, sessionId, referenceId, resource } = approval
  const store = storeSqlOf(context)
  const consent = store.table('oauth_consent')
  const c = consent.columns
  const session = store.table('session')
  const s = session.columns
  await store.db.transaction().execute(async (trx) => {
    // The provider sets the deadline. Translate its remaining lifetime to the database clock
    // at BEGIN, before either lock can wait. Recheck both clocks when updating the locked row.
    const started = new Date()
    await sql`select id from ${store.table('user')} where id = ${userId} for no key update`.execute(trx)
    const { rows } = await sql`select c.id from ${consent} c join ${session} s on ${sessionJoin(store)}
      where c.${c.user_id} = ${userId} and c.${c.client_id} = ${clientId} and c.${c.reference_id} = ${referenceId}
        and s.id = ${sessionId} and s.${s.impersonated_by} is null for update of c, s`.execute(trx)
    if (!rows.length) throw ended()
    const now = sql`${new Date()}::timestamptz`
    const result = await sql`update ${session} set ${s.expires_at} = ${now} + ${context.sessionConfig.expiresIn} * interval '1 second', ${s.updated_at} = ${now}
      where id = ${sessionId} and ${s.expires_at} > ${now}
        and clock_timestamp() < transaction_timestamp() + (${s.expires_at} - ${started}::timestamptz)`.execute(trx)
    if (!result.numAffectedRows) throw ended()
    await sql`with replaced as (
      delete from ${consent} where ${c.user_id} = ${userId} and ${c.client_id} = ${clientId}
        and ${c.resources} = ${JSON.stringify([resource])}::jsonb
        and ${c.reference_id} like 'connection=%' and ${c.reference_id} <> ${referenceId}
      returning ${c.user_id}, ${c.reference_id}
    ) delete from ${session} s using replaced c where ${sessionJoin(store)}`.execute(trx)
  })
}

/** The usual refresh threshold and lifetime. A concurrent sign-out or renewal leaves nothing to do. */
export const extendConnection = async (context: SessionContext, sessionId: string, userId: string) => {
  const store = storeSqlOf(context)
  const session = store.table('session')
  const s = session.columns
  const { expiresIn, updateAge } = context.sessionConfig
  // Lock only a due row. Materialize it before testing the deadline, since Postgres can
  // otherwise test expiry before waiting and never recheck an unchanged row.
  await sql`with due as materialized (
    select id, ${s.expires_at} as deadline from ${session}
    where id = ${sessionId} and ${s.user_id} = ${userId} and ${s.token} like ${connectionTokenPrefix + '%'} and ${s.impersonated_by} is null
      and ${s.expires_at} > statement_timestamp()
      and ${s.expires_at} <= statement_timestamp() + ${expiresIn - updateAge} * interval '1 second'
    for no key update
  ) update ${session} s set ${s.expires_at} = statement_timestamp() + ${expiresIn} * interval '1 second', ${s.updated_at} = statement_timestamp()
    from due where s.id = due.id and due.deadline > clock_timestamp()`.execute(store.db)
}
