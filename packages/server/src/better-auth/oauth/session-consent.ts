import { createHash } from 'node:crypto'
import type { DBAdapter } from 'better-auth'
import { sql } from 'kysely'
import { uuid } from 'zod'
import type { AuthContext } from '../organizations/store'
import { storeSqlOf } from '../store/store-sql'
import { grantReference, readGrantReference } from '../mcp/grant-reference'
import { isStaffSession } from '../staff-checks'
import { isConnectionToken } from '../session-credentials'
import { mcpScope } from '../mcp/mcp-plugins'
import { allowsGrant, type Client, type ClientPolicies } from './client-policy'
import { clientBinding } from './client-store'
import { sessionJoin } from './connection-session'

type Adapter = Pick<DBAdapter, 'findOne'>
type Consent = { id: string; referenceId: string; scopes: string[]; resources: string[] }
type Owner = { clientId: string; userId: string }
type Permission = Owner & { resource: string; binding: string; scopes: string[]; choices: boolean }
type Connection = Permission & { sessionId: string }

export const isSessionConsent = (reference?: string | null) => reference?.startsWith('connection=') === true

// The provider asks twice on Allow, first to write the consent and again to issue the code.
// Only that request reuses the decision. A new authorization always asks the person again.
export const sessionConsent = ({ clientId, userId, resource, binding, scopes, choices }: Permission, grant: string, revision: string) => {
  // Switching between built-in and app-only tools needs a new Allow. Renaming the function does not.
  const key = JSON.stringify([clientId, userId, resource, binding, scopes.toSorted(), grant, ...(choices ? ['choices'] : [])])
  return `connection=${revision}&binding=${createHash('sha256').update(key).digest('hex')}&${grant}`
}

// One row per client and role/organization across MCP addresses. An earlier standalone permission
// has no session. Return it without access so it can be forgotten.
export const sessionConsents = async (context: Pick<AuthContext, 'options'>, userId: string) => {
  const store = storeSqlOf(context)
  const consents = store.table('oauth_consent')
  const sessions = store.table('session')
  const c = consents.columns
  const s = sessions.columns
  const { rows } = await sql<{ clientId: string; referenceId: string | null; createdAt: Date }>`
    select c.${c.client_id} as "clientId", substring(c.${c.reference_id} from '&binding=[^&]+&(.*)$') as "referenceId",
      max(coalesce(c.${c.updated_at}, c.${c.created_at})) as "createdAt"
    from ${consents} c left join ${sessions} s on ${sessionJoin(store)}
      and s.${s.expires_at} > ${new Date()} and s.${s.impersonated_by} is null
    where c.${c.user_id} = ${userId} and (s.id is not null or c.${c.reference_id} not like 'connection=%')
    group by 1, 2 order by 1, 2`.execute(store.db)
  return rows
}

export const liveSession = async (adapter: Adapter, userId: string, sessionId: string) => {
  const session = await adapter.findOne<{ userId: string; expiresAt: Date; impersonatedBy?: string | null; token: string }>({
    model: 'session', where: [{ field: 'id', value: sessionId }],
  })
  return session && session.userId === userId && session.expiresAt > new Date() && !isStaffSession(session)
    && !isConnectionToken(session.token)
}

// Codes and refresh tokens carry the private consent reference. Access tokens carry only the row id.
export const liveConnection = async (context: Pick<AuthContext, 'options'>, connection: Connection, by: 'referenceId' | 'id', value: string) => {
  if (!value || !connection.sessionId) return
  const { userId, clientId, sessionId } = connection
  const store = storeSqlOf(context)
  const consents = store.table('oauth_consent')
  const sessions = store.table('session')
  const c = consents.columns
  const s = sessions.columns
  const { rows: [consent] } = await sql<Consent>`
    select c.id, c.${c.reference_id} as "referenceId", c.${c.scopes} as scopes, c.${c.resources} as resources
    from ${consents} c join ${sessions} s on ${sessionJoin(store)}
    where c.${c.client_id} = ${clientId} and c.${c.user_id} = ${userId}
      and ${by === 'id' ? sql`c.id` : sql`c.${c.reference_id}`} = ${value}
      and s.id = ${sessionId} and s.${s.expires_at} > ${new Date()} and s.${s.impersonated_by} is null`.execute(store.db)
  return boundConsent(consent, connection)
}

const boundConsent = (consent: Consent | undefined, connection: Permission) => {
  if (!consent?.referenceId || consent.resources?.length !== 1 || consent.resources[0] !== connection.resource) return
  if (!connection.scopes.every((scope) => consent.scopes.includes(scope))) return
  const grant = grantReference(readGrantReference(consent.referenceId))
  const revision = new URLSearchParams(consent.referenceId).get('connection')
  if (!revision || consent.referenceId !== sessionConsent({ ...connection, scopes: consent.scopes }, grant, revision)) return
  return consent.id
}

/** Resolve a consent in the other direction for device sign-in, with the same binding as a grant. */
export const deviceConnection = async (context: AuthContext, policies: ClientPolicies, userId: string, consentId: string) => {
  if (context.options.advanced?.database?.generateId === 'uuid' && !uuid().safeParse(consentId).success) return
  const store = storeSqlOf(context)
  const consents = store.table('oauth_consent')
  const sessions = store.table('session')
  const c = consents.columns
  const s = sessions.columns
  const { rows: [consent] } = await sql<Consent & { clientId: string; sessionId: string }>`
    select c.id, c.${c.client_id} as "clientId", c.${c.reference_id} as "referenceId", c.${c.scopes} as scopes,
      c.${c.resources} as resources, s.id as "sessionId"
    from ${consents} c join ${sessions} s on ${sessionJoin(store)}
    where c.id = ${consentId} and c.${c.user_id} = ${userId}
      and s.${s.expires_at} > ${new Date()} and s.${s.impersonated_by} is null`.execute(store.db)
  if (!consent || consent.id !== consentId || !consent.resources || !consent.scopes.includes(mcpScope)) return
  const { clientId, sessionId, scopes, resources } = consent
  const client = await context.adapter.findOne<Client>({ model: 'oauthClient', where: [{ field: 'clientId', value: clientId }] })
  const policy = client && policies.resolve(client)
  if (!policy || !allowsGrant(policy, 'authorization_code', scopes, resources)) return
  const permission = { userId, clientId, resource: resources[0]!, scopes, binding: clientBinding(client, true), choices: Boolean(policies.connectPageSection) }
  if (boundConsent(consent, permission)) return { sessionId, clientId }
}
