import { connectRoute, ownPagesSegment, signInRoute } from '@protobase/schema'
import { releaseSignatureFile, releaseStatementFile, serviceWorkerFile } from '@protobase/schema/internal'
import { pngIcons } from '../../web-app/app-icons'
import { faviconPath } from '../../web-app/web-manifest'
import { authBasePath } from '../auth-base-path'
import { apiResourcePath } from '../oauth-api'
import { isOAuthWellKnownPath } from '../origins'

export const healthPath = '/health'

// The server and CLI answer these paths on every host. The API includes the jobs drain and relay.
export const reservedMcpPaths = [
  apiResourcePath, authBasePath, '/.well-known', healthPath,
  '/index.html', '/assets', '/frames', '/protobase.theme.css', '/favicon.ico', faviconPath,
  ...Object.values(pngIcons).map(({ file }) => `/${file}`),
  `/${serviceWorkerFile}`, `/${releaseStatementFile}`, `/${releaseSignatureFile}`,
]

const decodedPath = (url: URL, setting: string) => {
  try {
    return decodeURIComponent(url.pathname)
  } catch {
    throw new Error(`${setting} has an invalid path in ${url.href}`)
  }
}

const atOrBelow = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`)

export const checkAdditionalPath = (url: URL, paths: string[], path = decodedPath(url, 'auth.mcp.additionalUrls')) => {
  const reserved = paths.find((prefix) => atOrBelow(path, prefix))
  if (reserved) throw new Error(`auth.mcp.additionalUrls cannot use ${url.href} because Protobase reserves ${reserved} and everything below it on every host. Choose another path.`)
}

/** Browser pages belong to every host the app serves, including its other sign-in origins. */
export const checkMcpAddress = (url: URL, primary: boolean, originSetting: 'url' | 'auth.origins' | undefined, connectPage: string) => {
  const setting = primary ? 'auth.mcp.path' : 'auth.mcp.additionalUrls'
  const path = decodedPath(url, setting)
  if (originSetting) {
    if (path === '/') throw new Error(`${setting} cannot use ${url.href}. The app serves its home page here through ${originSetting}. The endpoint must be a path below the app's origin.`)
    // Login, consent and the second step share the provider's connect page.
    const connect = decodedPath(new URL(connectPage, url.origin), 'auth.mcp.connectPage').replace(/\/+$/, '')
    if (atOrBelow(path, connect)) throw new Error(`${setting} cannot use ${url.href} because auth.mcp.connectPage reserves ${connectPage} and everything below it on the host set by ${originSetting}. Choose another path.`)
    const page = [signInRoute, connectRoute, `/${ownPagesSegment}`].find((prefix) => atOrBelow(path, prefix))
    if (page) throw new Error(`${setting} cannot use ${url.href} because Protobase reserves ${page} and everything below it on the host set by ${originSetting}. Choose another path.`)
  }
  if (primary) {
    if (isOAuthWellKnownPath(path) || atOrBelow(path, authBasePath)) throw new Error(`${setting} cannot use ${url.href} because sign-in and discovery need that path. Choose another MCP address.`)
    return
  }
  if (path !== '/' && path.endsWith('/')) throw new Error(`${setting} must omit the trailing slash from ${url.href}`)
  if (path.includes('//') || /%2f|%5c/i.test(url.pathname)) throw new Error(`${setting} must use single, literal slashes in ${url.href}`)
  checkAdditionalPath(url, reservedMcpPaths, path)
}
