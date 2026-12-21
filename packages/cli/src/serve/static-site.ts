import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { getMimeType } from 'hono/utils/mime'
import { faviconIcoFile, faviconIcoPath } from '../build/favicon-ico'
import { framesFolder } from '../frames/frames-folder'

export type StaticSite = {
  // Absolute folder with index.html and assets/.
  publicDir: string
  // The page a navigation to a path that is no file gets, relative to publicDir.
  spa: string
  // A shell of the server's own (absolute `dir`): it answers its `paths`, the root and navigations instead of the copy
  // in publicDir.
  shell?: { dir: string; paths: string[] }
}

const missing = ['ENOENT', 'ENOTDIR']

const statOrUndefined = (file: string) =>
  stat(file).catch((error: NodeJS.ErrnoException) => {
    if (missing.includes(error.code ?? '')) return undefined
    throw error
  })

const decodePath = (pathname: string) => {
  try {
    return decodeURIComponent(pathname)
  } catch (error) {
    if (error instanceof URIError) return undefined
    throw error
  }
}

// The file a URL path names inside publicDir, a folder meaning its index.html; nothing outside publicDir.
const fileFor = async (publicDir: string, pathname: string) => {
  const decoded = decodePath(pathname)
  if (decoded === undefined || decoded.includes('\0')) return undefined
  const file = path.join(publicDir, decoded)
  if (file !== publicDir && !file.startsWith(`${publicDir}${path.sep}`)) return undefined
  const info = await statOrUndefined(file)
  if (info?.isFile()) return file
  if (!info?.isDirectory()) return undefined
  const index = path.join(file, 'index.html')
  return (await statOrUndefined(index))?.isFile() ? index : undefined
}

const folders = (root: string, file: string) => path.relative(root, file).split(path.sep).slice(0, -1)

// Vite names everything under an assets/ folder by its content hash, the shell's, and the build
// each frame's page in frames/, so it never changes; the rest is revalidated.
const cacheControl = (root: string, file: string) => {
  const [top] = folders(root, file)
  return folders(root, file).includes('assets') || top === framesFolder ? 'public, max-age=31536000, immutable' : 'no-cache'
}

/**
 * Headers that keep every page of the UI out of other sites' frames, so none can put a click on a page of the app,
 * such as Allow on the connect page, under its own, and that let the page load no frame of its own but those it writes
 * itself (`srcdoc`), so a frame element's code cannot leave its checked page for another that the app would take as it.
 * A host that serves `public/` itself should send them too.
 */
export const frameHeaders = { 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'; frame-src 'none'" } as const

/**
 * Headers of a frame element's page, which the app reads as data and draws in a sandboxed frame of its own: opened
 * by itself, the page runs nothing and has an opaque origin, so its code never runs as the app. A host that serves
 * `public/` itself should send them for `frames/` too.
 */
export const framePageHeaders = { 'content-security-policy': "sandbox; default-src 'none'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' } as const

/**
 * Headers of an SVG, such as the project's favicon: drawn as an icon or an image it runs nothing anyway, and opened by
 * itself it runs no script either, so a favicon holding one never runs on the app's origin. A host that serves
 * `public/` itself should send them for its `.svg` files too.
 */
export const svgHeaders = { 'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'", 'x-content-type-options': 'nosniff' } as const

const fileResponse = async (root: string, file: string) =>
  new Response(await readFile(file), {
    headers: {
      'content-type': getMimeType(file) ?? 'application/octet-stream',
      'cache-control': cacheControl(root, file),
      ...frameHeaders,
      ...(folders(root, file)[0] === framesFolder && framePageHeaders),
      ...(file.toLowerCase().endsWith('.svg') && svgHeaders),
    },
  })

const isNavigation = (request: Request) => (request.headers.get('accept') ?? '').includes('text/html')

const isUnder = (paths: readonly string[], pathname: string) => paths.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))

/** The folder the site serves the URL path `pathname` from: its own shell's, for the shell's paths and the root, else publicDir. */
export const siteRoot = ({ publicDir, shell }: StaticSite, pathname: string) => (shell && (pathname === '/' || isUnder(shell.paths, pathname)) ? shell.dir : publicDir)

// A built UI as a host serves it: the file a GET or HEAD names, `/favicon.ico` the app's icon (see `faviconIcoFile`),
// else the SPA page for a navigation, else 404. With a shell of its own, the shell's paths and the SPA page come from it.
export const serveStaticSite = async (site: StaticSite, request: Request) => {
  const { publicDir, spa, shell } = site
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } })
  const pathname = new URL(request.url).pathname
  const appDir = shell?.dir ?? publicDir
  const icon = pathname === faviconIcoPath ? faviconIcoFile(publicDir) : undefined
  if (icon) return fileResponse(publicDir, icon)
  const root = siteRoot(site, pathname)
  const file = await fileFor(root, pathname)
  if (file) return fileResponse(root, file)
  if (isNavigation(request)) return fileResponse(appDir, path.join(appDir, spa))
  return new Response('Not Found', { status: 404 })
}
