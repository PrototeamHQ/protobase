import { batchEachQuery } from '@protobase/query'
import type { FieldModel } from '@protobase/schema'
import { appReadMaxBytes, isAppRead } from '@protobase/schema/internal'
import { HttpProblem, forbidden, notFound } from '../problem'
import type { Deps } from '../deps'
import { decodeKeyText } from '../key'
import { fetchRecord } from '../records'
import { downloadExpiry, readDownloadUrl } from './download-url'
import { contentDisposition } from './media-types'
import type { FileStore } from './store'
import { isFilePath, parseUri, tenantSegment, variantPaths, type FileRef } from './uri'

const gone = () => notFound('There is no such file')

/** One `bytes=start-end` range, inclusive; `undefined` for none, `false` for one that cannot be served. */
export const rangeOf = (header: string | null, size: number) => {
  if (!header) return undefined
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match || (match[1] === '' && match[2] === '')) return false
  const start = match[1] === '' ? Math.max(size - Number(match[2]), 0) : Number(match[1])
  const end = match[1] === '' || match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1)
  return start <= end && start < size ? { start, end } : false
}

// The file a stored value names, when it is the file at `path` of `provider` or one of its variants is.
const heldFile = (value: unknown, provider: string, path: string) => {
  const ref = typeof value === 'string' ? parseUri(value) : undefined
  if (!ref || ref.provider !== provider) return undefined
  return ref.path === path || Object.values(variantPaths(ref)).includes(path) ? ref : undefined
}

// The type the row's type field holds for the file itself, not a variant, when it is a type the app's table knows, so a
// download is never served as a type outside it.
const heldType = (deps: Deps, row: Record<string, unknown>, field: FieldModel, held: FileRef, path: string) => {
  const type = field.file!.typeField === undefined || held.path !== path ? undefined : row[field.file!.typeField]
  return typeof type === 'string' && deps.files!.types.isKnownType(type) ? type : undefined
}

// The row behind a signed URL still holds this file, or the file it is a variant of, and it sits under that row's tenant.
const grantedFile = async (deps: Deps, provider: string, path: string, query: URLSearchParams) => {
  const read = await readDownloadUrl(deps.files!.signer, provider, path, query)
  if (read.status === 'invalid') throw forbidden('invalid-signature', 'This file link is not valid')
  if (read.status === 'expired') throw forbidden('link-expired', 'This file link expired; load the record again for a new one')
  const { grant } = read
  const entry = deps.registry.find(grant.resource)
  const field = entry?.model.fields[grant.field]
  if (!entry || field?.type !== 'file') throw gone()
  const tenantField = entry.model.tenant ? entry.model.fields[entry.model.tenant] : undefined
  const typeField = field.file?.typeField === undefined ? undefined : entry.model.fields[field.file.typeField]
  const fields = [field, ...(tenantField ? [tenantField] : []), ...(typeField ? [typeField] : [])]
  const row = await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, (trx) => fetchRecord(trx, entry, decodeKeyText(entry, grant.key), undefined, { deleted: 'show', fields }))
  const value = row?.record[field.name]
  const held = heldFile(value, provider, path)
  if (!held) throw gone()
  if (tenantField && path.split('/')[0] !== (await tenantSegment(row!.record[tenantField.name] as string | number))) throw gone()
  return { name: held.name, type: heldType(deps, row!.record, field, held, path), expires: grant.expires }
}

// A store that links its own bytes, such as a bucket: the browser downloads from there for as long as the app's link
// lasts, never through the app.
const redirectToStore = async (store: FileStore, path: string, type: string, name: string, expires: number) => {
  const location = await store.downloadUrl!(path, { expires, type, disposition: contentDisposition(name, type) })
  const seconds = Math.max(expires - Math.floor(Date.now() / 1000), 0)
  return new Response(null, { status: 302, headers: { location, 'cache-control': `private, max-age=${seconds}` } })
}

// The bytes of an app read, failing the stream past `appReadMaxBytes`: the read is limited by what it streams, not by the
// size the store reported.
const appReadBody = (body: ReadableStream<Uint8Array>) => {
  let read = 0
  const limited = new TransformStream<Uint8Array, Uint8Array>({
    transform: (chunk, controller) => {
      read += chunk.length
      if (read > appReadMaxBytes) throw new Error(`The file is larger than the ${appReadMaxBytes} bytes an app read takes`)
      controller.enqueue(chunk)
    },
  })
  return body.pipeThrough(limited)
}

/**
 * `GET <systemPath>/files/<provider>/<path>`: a public provider's file for anyone; a private one's only through a signed
 * URL whose row still holds it. The Content-Type comes from the row's type field when the field has one and it holds a
 * type the app's table knows, else from the path's extension, never from what a client sent, and
 * nothing renders: `nosniff`, a sandboxing CSP, and `inline` only for images, PDF, audio and video. A store with its own
 * download links gets a redirect to one instead, with the same type and disposition, except for an app read (`appReadUrl`):
 * a page reading the file with `fetch` gets the bytes from the app's origin, up to `appReadMaxBytes`, since a bucket
 * sends no CORS headers. A whole app read goes without Content-Length and fails past the limit as it streams.
 */
export const serveFile = async (deps: Deps, request: Request, provider: string, path: string) => {
  const files = deps.files
  const configured = files?.providers[provider]
  if (!files || !configured || !isFilePath(path)) throw gone()
  const query = new URL(request.url).searchParams
  const granted = configured.public ? undefined : await grantedFile(deps, provider, path, query)
  const appRead = isAppRead(query)
  const type = granted?.type ?? files.types.servedType(path)
  const name = files.types.downloadName(granted?.name ?? path.slice(path.lastIndexOf('/') + 1), type)
  if (configured.store.downloadUrl && !appRead) return redirectToStore(configured.store, path, type, name, granted?.expires ?? downloadExpiry())

  const object = await configured.store.head(path)
  if (!object) throw gone()
  if (appRead && object.size > appReadMaxBytes) throw forbidden('too-large-to-read', 'This file is too large to read in the app; download it instead')
  const caching = granted ? `private, max-age=${Math.max(granted.expires - Math.floor(Date.now() / 1000), 0)}` : 'public, max-age=31536000, immutable'
  const headers: Record<string, string> = {
    'content-type': type,
    'content-disposition': contentDisposition(name, type),
    'x-content-type-options': 'nosniff',
    'content-security-policy': "sandbox; default-src 'none'",
    'cache-control': caching,
    'accept-ranges': 'bytes',
  }
  const range = rangeOf(request.headers.get('range'), object.size)
  if (range === false) throw new HttpProblem(416, 'range-not-satisfiable', 'Range Not Satisfiable', 'The requested range is outside the file', {}, { 'content-range': `bytes */${object.size}` })
  const body = await configured.store.read(path, range)
  if (!body) throw gone()
  if (range) return new Response(body, { status: 206, headers: { ...headers, 'content-length': String(range.end - range.start + 1), 'content-range': `bytes ${range.start}-${range.end}/${object.size}` } })
  if (appRead) return new Response(appReadBody(body), { status: 200, headers })
  return new Response(body, { status: 200, headers: { ...headers, 'content-length': String(object.size) } })
}
