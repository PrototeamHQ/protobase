import { signJWT, type JwtOptions } from 'better-auth/plugins'
import type { AdminAuth } from '../create-auth'
import { mcpDeviceType } from '../../auth/mcp-device-type'
import { deviceRequest, digest, proofSeconds, type DeviceRequest, type DeviceTarget } from '../mcp-device/proof'
import { mcpDeviceRevision } from '../mcp-device/security-revision'
import type { AuthContext } from '../organizations/store'
import { isStaffSession } from '../staff-checks'
import { bannedNow } from '../token-standing'
import { deviceNameOf, grantSubject } from './grant-subjects'
import { recordAudience } from './session-audiences'
import { sessionSid } from './session-ids'

/** The live grant the provider has authorized for this destination, including its original address and absolute deadline. */
export type DeviceConnection = {
  userId: string
  sessionId: string
  securityRevision: string
  clientId: string
  connectionId: string
  email: string
  expiresAt: Date
  deviceName?: string
}

/**
 * Server only. The caller checks the connection and resolves the authorized workspace on each request.
 * Recheck its originating session here and record the origin for the same logout that reaches a phone.
 */
export const issueMcpDeviceProof = async (auth: AdminAuth, connection: DeviceConnection, target: DeviceTarget, input: DeviceRequest) => {
  const request = deviceRequest.parse(input)
  const { endpoint, workspace } = target
  const url = new URL(endpoint)
  if (!auth.openIdProvider || !workspace || url.protocol !== 'https:' || url.pathname === '/' || endpoint !== url.origin + url.pathname) throw new Error('Expected an OpenID provider and an exact HTTPS MCP device endpoint')
  const { sessionId, userId, clientId, connectionId, email, expiresAt } = connection
  if (!sessionId || !userId || !connectionId || !clientId) throw new Error('Expected a complete MCP device connection')
  const context = await auth.$context as unknown as AuthContext
  const session = await context.adapter.findOne<{ userId: string; expiresAt: Date; impersonatedBy?: string | null }>({ model: 'session', where: [{ field: 'id', value: sessionId }] })
  const user = await context.adapter.findOne<{ email: string; emailVerified: boolean; banned?: boolean; banExpires?: Date }>({ model: 'user', where: [{ field: 'id', value: userId }] })
  if (!session || session.userId !== userId || isStaffSession(session) || !user?.emailVerified || user.email !== email || bannedNow(user, new Date())) throw new Error('The MCP device sign-in no longer stands')
  if (connection.securityRevision !== await mcpDeviceRevision(auth, userId)) throw new Error('The MCP device connection was revoked')
  const deadline = Math.floor(expiresAt.getTime() / 1000)
  const iat = Math.floor(Date.now() / 1000)
  const exp = Math.min(iat + proofSeconds, deadline, Math.floor(session.expiresAt.getTime() / 1000))
  if (!Number.isSafeInteger(deadline) || !(exp > iat)) throw new Error('The MCP device connection expired')
  const client = digest(['mcp-client', workspace, clientId])
  const person = digest(['mcp-person', workspace, userId, connectionId])
  const sub = 'mcp:' + await grantSubject(digest([workspace, client, connectionId]))
  const sid = await sessionSid(url.origin, sessionId)
  await recordAudience(context, sessionId, { audience: url.origin, subject: sub })
  const { options } = context.getPlugin('jwt') as unknown as { options: JwtOptions }
  const payload = {
    purpose: 'mcp-device', aud: endpoint, workspace, sub, sid, person, client, deadline, exp, iat, jti: crypto.randomUUID(),
    operation: request.operation, digest: digest(request),
    ...(request.operation === 'call' && { tool: request.tool }),
    ...(request.operation === 'enroll' && { email, email_verified: true, device_name: deviceNameOf(connection.deviceName) }),
  }
  return signJWT({ context } as never, { options, payload, header: { typ: mcpDeviceType } })
}
