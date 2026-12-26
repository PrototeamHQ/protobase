import type { JWTPayload } from 'jose'
import { messages } from '../locale/messages'
import { headersLocale } from '../locale/request-locale'
import { forbidden, unauthorized } from '../problem'
import { openIdScopes } from './openid-provider/openid-provider-options'

const text = messages('better-auth')
type AccessScope = 'api' | 'mcp'

const invalid = () => unauthorized('The access token is invalid')

// Read only verified claims. The provider also puts a sid on grants, but that session never owns the grant.
export const signedStanding = (payload: JWTPayload, typ: string | undefined, app: string | string[]) => {
  const { standing, aud, sub, sid, client_id: client } = payload
  if (typeof aud !== 'string' || typeof sub !== 'string' || !sub || typeof payload.exp !== 'number' || typeof payload.iat !== 'number') throw invalid()
  if (typ !== undefined && typeof typ !== 'string') throw invalid()
  if (standing === 'grant') {
    if (typ?.toLowerCase() !== 'at+jwt' || typeof client !== 'string' || !client) throw invalid()
    return standing
  }
  if (!(Array.isArray(app) ? app.includes(aud) : app === aud) || client !== undefined || (typ && typ.toLowerCase() !== 'jwt')) throw invalid()
  if (standing === 'session' && typeof sid === 'string' && sid) return standing
  if (standing === 'host' && sid === undefined && Number.isSafeInteger(payload.rev)) return standing
  throw invalid()
}

/** Check the requested scope only after verification and standing, so an ended token always gets a 401. */
export const requireScope = (scopes: readonly string[], required: AccessScope, request: Request) => {
  if (!Array.isArray(scopes) || !scopes.length || !scopes.every((s) => s === 'api' || s === 'mcp' || s === 'offline_access' || openIdScopes.includes(s))) throw invalid()
  if (!scopes.includes(required)) throw forbidden('insufficient-scope', text(headersLocale(request.headers))('scopeRequired', { scope: required }))
}
