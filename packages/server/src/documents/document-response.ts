import type { Deps } from '../deps'
import { contentDisposition } from '../files/media-types'
import { parseUri } from '../files/uri'
import { notFound } from '../problem'
import type { Entry } from '../registry'
import type { Row, Session } from '../types'
import { documentFilename, documentRecord, drawDocument, servedDocument } from './render-document'
import type { ServedDocument } from './check-documents'

// `GET <api>/<resource>/<key>/<name>`: the file of a record's document, the one its `stored` field holds, such as the
// PDF of an issued invoice, else drawn now as the caller reads the record, each time, since what it reads may change.

const headers = (type: string, filename: string) => ({
  'content-type': type,
  'content-disposition': contentDisposition(filename, type),
  'x-content-type-options': 'nosniff',
  'cache-control': 'private, no-cache',
})

// The file the record's stored field holds, as the caller reads it, when it holds one in a store the app has
const storedFile = async (deps: Deps, served: ServedDocument, record: Row) => {
  const field = served.model.stored
  const value = field === undefined ? undefined : (record[field] as { uri?: unknown } | null | undefined)
  const ref = typeof value?.uri === 'string' ? parseUri(value.uri) : undefined
  const store = ref && deps.files?.providers[ref.provider]?.store
  if (!ref || !store) return
  const body = await store.read(ref.path)
  if (!body) throw notFound('The stored file of this document is gone')
  return body
}

export const documentResponse = async (deps: Deps, entry: Entry, session: Session, key: (string | number)[], name: string) => {
  const served = servedDocument(deps, entry.name, name)
  const record = await documentRecord(deps, entry, session, key)
  const filename = documentFilename(served, record)
  const stored = await storedFile(deps, served, record)
  if (stored) return new Response(stored, { status: 200, headers: headers(served.renderer.type, filename) })
  const drawn = await drawDocument(deps, session, served, record)
  return new Response(drawn.bytes, { status: 200, headers: { ...headers(drawn.type, filename), 'content-length': String(drawn.bytes.length) } })
}
