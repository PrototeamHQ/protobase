import { readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { getMimeType } from 'hono/utils/mime'
import { isReleaseSignature, releaseSignatureFile, releaseSignatureHeader, releaseStatementFile } from '@protobase/schema/internal'
import { faviconIcoFile, faviconIcoPath } from '../build/favicon-ico'
import { framesFolder } from '../frames/frames-folder'

export type StaticSite = {
  // Absolute folder with index.html and assets/.
  publicDir: string
  // The page a navigation to a path that is no file gets, relative to publicDir.
  spa: string
  // A shell of the server's own (absolute `dir`): it answers its `paths`, the root and navigations instead of the copy
  // in publicDir, and the paths of the mobile app's `release` the folder carries, byte for byte as they are there
  shell?: { dir: string; paths: string[]; release?: string[] }
}

const absent = ['ENOENT', 'ENOTDIR']

const statOrUndefined = (file: string) =>
  stat(file).catch((error: NodeJS.ErrnoException) => {
    if (absent.includes(error.code ?? '')) return undefined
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
// each frame's page in frames/, so it never changes. The app's page is stored nowhere, the browser's back-forward cache
// included, which would bring back what someone saw after they signed out; the rest is revalidated.
const cacheControl = (root: string, file: string) => {
  const [top] = folders(root, file)
  if (folders(root, file).includes('assets') || top === framesFolder) return 'public, max-age=31536000, immutable'
  return file.endsWith('.html') ? 'no-store' : 'no-cache'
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

const fileResponse = async (root: string, file: string) => {
  const headers: Record<string, string> = {}
  let source = file
  if (file === path.join(root, releaseStatementFile)) {
    // Resolve a deployment symlink once so switching it cannot pair files from different releases.
    const releaseDir = await realpath(root)
    source = path.join(releaseDir, releaseStatementFile)
    const signature = await readFile(path.join(releaseDir, releaseSignatureFile), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (absent.includes(error.code ?? '')) return
      throw error
    })
    if (signature !== undefined) {
      if (!isReleaseSignature(signature)) return new Response(`Malformed ${releaseSignatureFile}`, { status: 500 })
      headers[releaseSignatureHeader] = signature
    }
  }
  return new Response(await readFile(source), {
    headers: {
      'content-type': getMimeType(file) ?? 'application/octet-stream',
      'cache-control': cacheControl(root, file),
      ...frameHeaders,
      ...headers,
      ...(folders(root, file)[0] === framesFolder && framePageHeaders),
    },
  })
}

const isNavigation = (request: Request) => (request.headers.get('accept') ?? '').includes('text/html')

const isUnder = (paths: readonly string[], pathname: string) => paths.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))

/** The folder the site serves the URL path `pathname` from: its own shell's, for the root, the shell's paths and the release's it carries, else publicDir. */
export const siteRoot = ({ publicDir, shell }: StaticSite, pathname: string) => (shell && (pathname === '/' || isUnder(shell.paths, pathname) || shell.release?.includes(pathname)) ? shell.dir : publicDir)

/** The page of a shell of the server's own, which its root and every navigation answer. */
const shellPageFile = 'index.html'

// A built UI as a host serves it: the file a GET or HEAD names, `/favicon.ico` the app's icon (see `faviconIcoFile`),
// else the SPA page for a navigation, else 404. With a shell of its own, the shell's paths and its own page come from it.
export const serveStaticSite = async (site: StaticSite, request: Request) => {
  const { publicDir, spa, shell } = site
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } })
  const pathname = sitePath(new URL(request.url).pathname)
  const noFile = () => {
    if (!isNavigation(request)) return new Response('Not Found', { status: 404 })
    return shell ? fileResponse(shell.dir, path.join(shell.dir, shellPageFile)) : fileResponse(publicDir, path.join(publicDir, spa))
  }
  // A path that cannot be decoded, such as `/100%`, names no file: the app's page says it is not found
  if (pathname === undefined) return noFile()
  // The release the bundle was built with names the bundle's copy of the shell, which this site does not serve
  if (shell && !shell.release && (pathname === `/${releaseStatementFile}` || pathname === `/${releaseSignatureFile}`)) return new Response('Not Found', { status: 404 })
  const icon = pathname === faviconIcoPath ? faviconIcoFile(publicDir) : undefined
  if (icon) return fileResponse(publicDir, icon)
  const root = siteRoot(site, pathname)
  const file = await fileFor(root, pathname)
  return file ? fileResponse(root, file) : noFile()
}
