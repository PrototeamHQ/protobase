import { createHash } from 'node:crypto'
import type { DBAdapter } from 'better-auth'
import { grantReference, readGrantReference } from '../mcp/grant-reference'
import { isStaffSession } from '../staff-checks'

type Adapter = Pick<DBAdapter, 'findOne'>
type Consent = { id: string; referenceId: string; scopes: string[]; resources: string[] }
type Owner = { clientId: string; userId: string }
type Connection = Owner & { sessionId: string; resource: string; binding: string; scopes: string[] }

const owner = ({ clientId, userId }: Owner) => [{ field: 'clientId', value: clientId }, { field: 'userId', value: userId }]

// Only hex digits reach the prefix comparison. A new consent always has a new suffix, even if a
// person disconnects and reconnects in the same session and the same clock tick.
export const connectionMarker = 'connection='
const prefix = ({ sessionId, resource, binding, scopes }: Connection, grant: string) => {
  const key = JSON.stringify([sessionId, resource, binding, scopes.toSorted(), grant])
  return `${connectionMarker}${createHash('sha256').update(key).digest('hex')}&`
}

export const sessionConsent = async (adapter: Adapter, connection: Connection, grant: string) => {
  const start = prefix(connection, grant)
  const existing = await adapter.findOne<Consent>({
    model: 'oauthConsent',
    where: [...owner(connection), { field: 'referenceId', operator: 'starts_with', value: start }],
  })
  return existing?.referenceId ?? `${start}revision=${crypto.randomUUID()}&${grant}`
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
