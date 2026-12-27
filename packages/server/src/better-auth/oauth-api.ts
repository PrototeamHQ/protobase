import { HttpProblem } from '../problem'
import type { Authenticator } from '../types'
import { protectedResourcePath } from './origins'
import type { ResolvedMcp } from './mcp/mcp-plugins'

/** The path of the app's API below its origin, which names it as an OAuth resource: `/api` and everything under it. */
export const apiResourcePath = '/api'

export type OAuthApiOptions = {
  /**
   * OAuth clients may ask for access tokens for the app's API (`resource=<origin>/api`), such as a native app that signs
   * in through the connect page. Key-bound tokens need a DPoP proof on every request. Off by default.
   */
  api?: boolean
}

/** The API as an OAuth resource: the audience of its tokens. */
export type OAuthApiResource = { resource: string }

const withoutSlash = (url: string) => url.replace(/\/+$/, '')

/**
 * The API's OAuth resource for an app at `baseURL` with `oauth.api`: the origin of `baseURL` with `/api`. It is never
 * the issuer, whose tokens the API takes without a grant check, nor the MCP resource, whose tokens MCP's own write
 * approval guards. It needs the provider `mcp` turns on.
 */
export const resolveOAuthApi = (baseURL: string, oauth: OAuthApiOptions | undefined, mcp: ResolvedMcp | undefined): OAuthApiResource | undefined => {
  if (oauth?.api !== true) return
  if (!mcp) throw new Error("auth.oauth.api needs auth.mcp, whose OAuth provider issues the API's tokens")
  const resource = `${new URL(baseURL).origin}${apiResourcePath}`
  if (resource === withoutSlash(baseURL)) throw new Error(`auth.oauth.api: the API's resource ${resource} is the app's url, whose own tokens the API takes; serve the app at its origin`)
  if (resource === mcp.resource) throw new Error(`auth.oauth.api: the API's resource ${resource} is the MCP endpoint's; give auth.mcp.path another path`)
  return { resource }
}

/** Include the API's scope in its challenge, preserving MissingCredentials for anonymous access. */
export const apiChallenges = (check: Authenticator, api?: OAuthApiResource): Authenticator => {
  if (!api) return check
  const metadata = new URL(protectedResourcePath + apiResourcePath, api.resource)
  const challenge = `Bearer scope="api", resource_metadata="${metadata}"`
  return async (request) => {
    try {
      return await check(request)
    } catch (error) {
      if (error instanceof HttpProblem) {
        if (error.status === 401) error.headers['www-authenticate'] = challenge
        if (error.slug === 'insufficient-scope') error.headers['www-authenticate'] = `${challenge}, error="insufficient_scope"`
      }
      throw error
    }
  }
}
