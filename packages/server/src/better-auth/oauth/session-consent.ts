import { createHash } from 'node:crypto'
import type { DBAdapter } from 'better-auth'
import { sql } from 'kysely'
import type { AuthContext } from '../organizations/store'
import { storeSqlOf } from '../store/store-sql'
import { grantReference, readGrantReference } from '../mcp/grant-reference'
import { isStaffSession } from '../staff-checks'

type Adapter = Pick<DBAdapter, 'findOne'>
type Consent = { id: string; referenceId: string; scopes: string[]; resources: string[] }
type Owner = { clientId: string; userId: string }
type Connection = Owner & { sessionId: string; resource: string; binding: string; scopes: string[] }

const owner = ({ clientId, userId }: Owner) => [{ field: 'clientId', value: clientId }, { field: 'userId', value: userId }]

export const isSessionConsent = (reference?: string | null) => reference?.startsWith('connection=') === true

// Only hex digits reach the prefix comparison. A new consent always has a new suffix, even if a
// person disconnects and reconnects in the same session and the same clock tick.
const prefix = ({ sessionId, resource, binding, scopes }: Connection, grant: string) => {
  const key = JSON.stringify([sessionId, resource, binding, scopes.toSorted(), grant])
  return `connection=${createHash('sha256').update(key).digest('hex')}&`
}

export const sessionConsent = async (adapter: Adapter, connection: Connection, grant: string) => {
  const start = prefix(connection, grant)
  const existing = await adapter.findOne<Consent>({
    model: 'oauthConsent',
    where: [...owner(connection), { field: 'referenceId', operator: 'starts_with', value: start }],
  })
  // The account list needs to join the approving session. Only this private reference contains the grant.
  return existing?.referenceId ?? `${start}revision=${crypto.randomUUID()}&session=${connection.sessionId}&${grant}`
}

// One row per client and role/organization, even across several sessions or MCP addresses.
// An earlier standalone permission has no session. Return it without access so it can be forgotten.
export const sessionConsents = async (context: Pick<AuthContext, 'options'>, userId: string) => {
  const store = storeSqlOf(context)
  const consents = store.table('oauth_consent')
  const sessions = store.table('session')
  const c = consents.columns
  const s = sessions.columns
  const { rows } = await sql<{ clientId: string; referenceId: string | null; createdAt: Date }>`
    select c.${c.client_id} as "clientId", substring(c.${c.reference_id} from '&session=[^&]+&(.*)$') as "referenceId",
      max(coalesce(c.${c.updated_at}, c.${c.created_at})) as "createdAt"
    from ${consents} c left join ${sessions} s
      on s.${s.user_id} = c.${c.user_id} and s.id::text = substring(c.${c.reference_id} from '&session=([^&]+)&')
      and s.${s.expires_at} > ${new Date()} and s.${s.impersonated_by} is null
    where c.${c.user_id} = ${userId} and (s.id is not null or c.${c.reference_id} not like 'connection=%')
    group by 1, 2 order by 1, 2`.execute(store.db)
  return rows
}

export const liveSession = async (adapter: Adapter, userId: string, sessionId: string) => {
  const session = await adapter.findOne<{ userId: string; expiresAt: Date; impersonatedBy?: string | null }>({
    model: 'session', where: [{ field: 'id', value: sessionId }],
  })
  return session && session.userId === userId && session.expiresAt > new Date() && !isStaffSession(session)
}

// Codes and refresh tokens carry the private consent reference. Access tokens carry only the row id.
export const liveConnection = async (adapter: Adapter, connection: Connection, by: 'referenceId' | 'id', value: string) => {
  if (!value || !connection.sessionId) return
  const consent = await adapter.findOne<Consent>({ model: 'oauthConsent', where: [...owner(connection), { field: by, value }] })
  if (!consent?.referenceId || consent.resources?.length !== 1 || consent.resources[0] !== connection.resource) return
  if (!connection.scopes.every((scope) => consent.scopes.includes(scope))) return
  const grant = grantReference(readGrantReference(consent.referenceId))
  if (!consent.referenceId.startsWith(prefix({ ...connection, scopes: consent.scopes }, grant))) return
  if (await liveSession(adapter, connection.userId, connection.sessionId)) return consent.id
}
