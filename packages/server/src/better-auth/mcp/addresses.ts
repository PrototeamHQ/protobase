import { getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/server'
import { checkAdditionalPath, reservedMcpPaths } from './reserved-paths'
import { authBasePath } from '../auth-base-path'
import { isOAuthWellKnownPath, protectedResourcePath } from '../origins'

// The edge may terminate TLS. Match the authority (including port) and path it preserved, then use
// only the configured public URL for metadata, challenges, token verification and DPoP.
const key = (url: URL) => url.host + url.pathname

const additionalUrl = (value: unknown, index: number) => {
  const name = `auth.mcp.additionalUrls[${index}]`
  const url = typeof value === 'string' && URL.canParse(value) && new URL(value)
  if (!url || url.protocol !== 'https:' || !url.hostname.split('.').every(Boolean) || url.username || url.password || /[?#*]|%(?![\da-f]{2})/i.test(url.href)) {
    throw new Error(`${name} must be an exact HTTPS URL such as https://tools.example.com/mcp, without credentials, a query, a fragment or a wildcard`)
  }
  if (value !== url.href && value !== url.origin) throw new Error(`${name} must use the exact URL ${url.href}`)
  return value
}

/** One endpoint per public address and one unambiguous resource per discovery document. */
export const mcpAddresses = (primary: string, additional: string[], issuer: string, signInPages: string[]) => {
  if (!Array.isArray(additional)) throw new Error('auth.mcp.additionalUrls must be a list of exact HTTPS URLs')
  const base = new URL(issuer)
  const resources = [primary, ...Array.from(additional, additionalUrl)]
  const endpoints = new Map<string, string>()
  const documents = new Map<string, string>()
  const roots = new Map<string, string | null>()
  for (const resource of resources) {
    const url = new URL(resource)
    const metadata = new URL(getOAuthProtectedResourceMetadataUrl(url))
    if (endpoints.has(key(url)) || documents.has(key(metadata))) throw new Error(`auth.mcp repeats the address or discovery path for ${resource}. List each address once.`)
    if (resource !== primary) checkAdditionalPath(url, reservedMcpPaths, url.host === base.host ? signInPages : [])
    else if (isOAuthWellKnownPath(url.pathname) || (url.host === base.host && (url.pathname === authBasePath || url.pathname.startsWith(`${authBasePath}/`)))) {
      throw new Error(`auth.mcp cannot use ${resource} because sign-in and discovery need that path. Choose another MCP address.`)
    }
    if (resource.replace(/\/$/, '') === base.href.replace(/\/$/, '')) throw new Error(`auth.mcp.additionalUrls and auth.mcp.path must not use the app's own sign-in URL. Give ${resource} a separate path.`)
    endpoints.set(key(url), resource)
    documents.set(key(metadata), resource)
    roots.set(url.host, roots.has(url.host) ? null : resource)
  }
  return {
    issuer: base.href.replace(/\/$/, ''),
    resources,
    endpoint: (url: URL) => endpoints.get(key(url)),
    discovery: (url: URL) => documents.get(key(url)) ?? (url.pathname === protectedResourcePath ? roots.get(url.host) : undefined),
  }
}
