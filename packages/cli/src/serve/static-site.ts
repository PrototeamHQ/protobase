import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { getMimeType } from 'hono/utils/mime'
import { releaseStatementFile } from '@protobase/schema/internal'
import { faviconIcoFile, faviconIcoPath } from '../build/favicon-ico'
import { framesFolder } from '../frames/frames-folder'
import { withInternalClient, type InternalClientModule } from './host-internal-client'

export type StaticSite = {
  // Absolute folder with index.html and assets/.
  publicDir: string
  // The page a navigation to a path that is no file gets, relative to publicDir.
  spa: string
  // A shell of the server's own (absolute `dir`): it answers its `paths`, the root and navigations instead of the copy
  // in publicDir, and the paths of the mobile app's `release` the folder carries, byte for byte as they are there
  shell?: { dir: string; paths: string[]; release?: string[] }
  // Without a shell of its own, the URL paths of the copy of the shell in publicDir, the manifest's `shell.paths`
  copied?: string[]
  // The hosting platform's own client code for the app, which the page of a shell of the server's own names
  internalClient?: InternalClientModule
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

// A URL path as the file it names reads it: decoded, `.` and `..` resolved, so `/assets/..%2Fown.html` is `/own.html`
// for every test of it, not only for the file found
const sitePath = (pathname: string) => {
  const decoded = decodePath(pathname)
  if (decoded === undefined || decoded.includes('\0')) return undefined
  return path.posix.normalize(decoded)
}

// The file a site path names inside publicDir, a folder meaning its index.html; nothing outside publicDir.
const fileFor = async (publicDir: string, pathname: string) => {
  const file = path.join(publicDir, pathname)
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
 * Headers of every file the site serves that is not the shell's own, such as the project's theme, favicon and icons:
 * a stylesheet, icon or image is drawn as before, and a file opened by itself, an `.svg`, `.html` or `.xml` the
 * project's build left there among them, runs no script on the app's origin. Only the shell's files run any: the
 * project ships no client code. A host that serves `public/` itself should send them for those files too.
 */
export const sandboxHeaders = { 'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'", 'x-content-type-options': 'nosniff' } as const

/**
 * Whether a site path, read from `root`, is one of the shell's own files, which alone run script. With a shell of the
 * server's own, only what is read from its folder is: what the bundle's manifest says counts for nothing, as the app's
 * build writes the manifest. Without one, the bundle's copy of the shell is served, by the manifest's paths.
 */
export const isShellFile = ({ shell, copied = [], spa }: StaticSite, root: string, pathname: string) => (shell ? root === shell.dir : pathname === '/' || isUnder(copied, pathname) || pathname === `/${spa}`)

const fileResponse = async (root: string, file: string, shellFile: boolean, body?: string) =>
  new Response(body ?? (await readFile(file)), {
    headers: {
      'content-type': getMimeType(file) ?? 'application/octet-stream',
      'cache-control': cacheControl(root, file),
      ...frameHeaders,
      ...(!shellFile && sandboxHeaders),
      ...(folders(root, file)[0] === framesFolder && framePageHeaders),
    },
  })

const isNavigation = (request: Request) => (request.headers.get('accept') ?? '').includes('text/html')

const isUnder = (paths: readonly string[], pathname: string) => paths.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))

/** The folder the site serves the URL path `pathname` from: its own shell's, for the root, the shell's paths and the release's it carries, else publicDir. */
export const siteRoot = ({ publicDir, shell }: StaticSite, pathname: string) => (shell && (pathname === '/' || isUnder(shell.paths, pathname) || shell.release?.includes(pathname)) ? shell.dir : publicDir)

// The page of a shell of the server's own, naming the platform's client code when the server has some for the app
const shellPage = async (site: StaticSite, shellDir: string) => {
  const page = path.join(shellDir, shellPageFile)
  if (!site.internalClient) return fileResponse(shellDir, page, true)
  return fileResponse(shellDir, page, true, withInternalClient(await readFile(page, 'utf8'), site.internalClient))
}

// The platform's client code, a script of the app's own origin as the shell's are
const internalClientResponse = (module: InternalClientModule) =>
  new Response(module.body, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', ...frameHeaders } })

/** The page of a shell of the server's own, which its root and every navigation answer. */
const shellPageFile = 'index.html'

// A built UI as a host serves it: the file a GET or HEAD names, `/favicon.ico` the app's icon (see `faviconIcoFile`),
// else the SPA page for a navigation, else 404. With a shell of its own, the shell's paths and its own page come from it.
export const serveStaticSite = async (site: StaticSite, request: Request) => {
  const { publicDir, spa, shell, internalClient } = site
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } })
  const pathname = sitePath(new URL(request.url).pathname)
  if (pathname === undefined) return new Response('Not Found', { status: 404 })
  if (shell && internalClient && pathname === internalClient.path) return internalClientResponse(internalClient)
  // The release the bundle was built with names the bundle's copy of the shell, which this site does not serve
  if (shell && !shell.release && pathname === `/${releaseStatementFile}`) return new Response('Not Found', { status: 404 })
  const icon = pathname === faviconIcoPath ? faviconIcoFile(publicDir) : undefined
  if (icon) return fileResponse(publicDir, icon, false)
  const root = siteRoot(site, pathname)
  const file = await fileFor(root, pathname)
  // The page as a file of the release stays as signed; the one the root and navigations get names the platform's code
  const released = shell?.release?.includes(pathname) === true
  if (shell && !released && file === path.join(shell.dir, shellPageFile)) return shellPage(site, shell.dir)
  if (file) return fileResponse(root, file, isShellFile(site, root, pathname))
  if (!isNavigation(request)) return new Response('Not Found', { status: 404 })
  return shell ? shellPage(site, shell.dir) : fileResponse(publicDir, path.join(publicDir, spa), true)
}
