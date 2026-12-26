import { ownPagesSegment } from '@protobase/schema'
import { releaseSignatureFile, releaseStatementFile, serviceWorkerFile } from '@protobase/schema/internal'
import { pngIcons } from '../../web-app/app-icons'
import { faviconPath } from '../../web-app/web-manifest'
import { authBasePath } from '../auth-base-path'
import { apiResourcePath } from '../oauth-api'

export const healthPath = '/health'

// The server and CLI answer these paths on every host. The API includes the jobs drain and relay.
export const reservedMcpPaths = [
  apiResourcePath, authBasePath, '/.well-known', healthPath, `/${ownPagesSegment}`,
  '/index.html', '/assets', '/frames', '/protobase.theme.css', '/favicon.ico', faviconPath,
  ...Object.values(pngIcons).map(({ file }) => `/${file}`),
  `/${serviceWorkerFile}`, `/${releaseStatementFile}`, `/${releaseSignatureFile}`,
]

export const checkAdditionalPath = (url: URL, paths: string[], signInPages: string[] = []) => {
  let path: string
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    throw new Error(`auth.mcp.additionalUrls has an invalid path in ${url.href}`)
  }
  if (path !== '/' && path.endsWith('/')) throw new Error(`auth.mcp.additionalUrls must omit the trailing slash from ${url.href}`)
  if (path.includes('//') || /%2f|%5c/i.test(url.pathname)) throw new Error(`auth.mcp.additionalUrls must use single, literal slashes in ${url.href}`)
  const atOrBelow = (prefix: string) => path === prefix || path.startsWith(`${prefix}/`)
  // Login, consent and the second step share the provider's connect page.
  for (const page of signInPages) {
    const prefix = decodeURIComponent(new URL(page, url.origin).pathname).replace(/\/+$/, '')
    if (atOrBelow(prefix)) throw new Error(`auth.mcp.additionalUrls cannot use ${url.href} because auth.mcp.connectPage reserves ${page} and everything below it on the app's host. Choose another path.`)
  }
  const reserved = paths.find(atOrBelow)
  if (reserved) throw new Error(`auth.mcp.additionalUrls cannot use ${url.href} because Protobase reserves ${reserved} and everything below it on every host. Choose another path.`)
}
