import type { JWTPayload } from 'jose'
import { messages } from '../locale/messages'
import { headersLocale } from '../locale/request-locale'
import { forbidden, unauthorized } from '../problem'
import { hostClientPrefix, isHostClientId } from './host-client'
import { clockToleranceSeconds } from './sign-in-token'
import { openIdScopes } from './openid-provider/openid-provider-options'

const text = messages('better-auth')
type AccessScope = 'api' | 'mcp'

export const deviceTokenSeconds = 180

const invalid = () => unauthorized('The access token is invalid')

// Read only verified claims. The provider also puts a sid on grants, but that session never owns the grant.
export const signedStanding = (payload: JWTPayload, typ: string | undefined, app: string | string[], device?: { issuer: string; clientId: string }) => {
  const { standing, aud, sub, sid, client_id: client } = payload
  if (typeof aud !== 'string' || typeof sub !== 'string' || !sub || typeof payload.exp !== 'number' || typeof payload.iat !== 'number') throw invalid()
  if (typ !== undefined && typeof typ !== 'string') throw invalid()
  if (device) {
    if (standing !== 'device' || payload.iss !== device.issuer || aud !== device.clientId || typ?.toLowerCase() !== 'at+jwt') throw invalid()
    if (typeof sid !== 'string' || !sid || client !== undefined || payload.scope !== 'mcp') throw invalid()
    if (payload.exp <= payload.iat || payload.exp - payload.iat > deviceTokenSeconds || payload.iat > Date.now() / 1000 + clockToleranceSeconds) throw invalid()
    return standing
  }
  if (standing === 'grant') {
    if (typ?.toLowerCase() !== 'at+jwt' || typeof client !== 'string' || !client || client.startsWith(hostClientPrefix)) throw invalid()
    return standing
  }
  if (!(Array.isArray(app) ? app.includes(aud) : app === aud) || (typ && typ.toLowerCase() !== 'jwt')) throw invalid()
  if (standing === 'session' && client === undefined && typeof sid === 'string' && sid) return standing
  if (standing === 'host' && sid === undefined && Number.isSafeInteger(payload.rev) && (client === undefined || isHostClientId(client))) return standing
  throw invalid()
}

/** Check the requested scope only after verification and standing, so an ended token always gets a 401. */
export const requireScope = (scopes: readonly string[], required: AccessScope, request: Request) => {
  if (!Array.isArray(scopes) || !scopes.length || !scopes.every((s) => s === 'api' || s === 'mcp' || s === 'offline_access' || openIdScopes.includes(s))) throw invalid()
  if (!scopes.includes(required)) throw forbidden('insufficient-scope', text(headersLocale(request.headers))('scopeRequired', { scope: required }))
}
