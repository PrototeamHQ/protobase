import { Hono, type Context } from 'hono'
import { batchAggregates } from '../aggregate-batch'
import { aggregate } from '../aggregate-groups'
import { facets, numericHistogram, timeSeries } from '../aggregate-service'
import { belongingFilter } from '../belongs-to'
import type { Deps } from '../deps'
import { keyFromPath } from '../key'
import { listRecords } from '../list-service'
import { mapRecords } from '../map-service'
import { listParams, parseParams } from '../params'
import { notFound } from '../problem'
import type { FilterExpr } from '@protobase/schema'
import { encodeKey } from '@protobase/schema/internal'
import type { Entry } from '../registry'
import type { AdminEnv } from '../types'
import { documentResponse } from '../documents/document-response'
import { uploadFile } from '../files/upload'
import { runWrite } from '../write-pipeline'
import { returnPreference } from './preferences'
import { asksLive } from '../live/token/live-preference'
import { liveHeaders } from '../live/token/live-headers'
import { resolveTarget, unknownAction } from './target'

/** Filters in a JSON body may be much longer than in a URL. */
const searchFilterLength = 200_000

const warningHeader = (warning?: string): Record<string, string> => (warning ? { 'X-Protobase-Warning': warning } : {})

// The list-style methods that read: a resource's own list, or one under a record with the same parameters.
const listMethod = async (c: Context<AdminEnv>, deps: Deps, entry: Entry, action: string, query: Record<string, string>, within?: FilterExpr) => {
  const session = c.get('session')
  if (action === '') {
    const { body, warning, token } = await listRecords(deps, entry, session, query, undefined, false, within, asksLive(c))
    return c.json(body, 200, { ...warningHeader(warning), ...liveHeaders(token) })
  }
  if (action === 'facets') {
    const { body, warning } = await facets(deps, entry, session, query, within)
    return c.json(body, 200, warningHeader(warning))
  }
  if (action === 'aggregate') {
    const { body, warning } = await aggregate(deps, entry, session, query, within)
    return c.json(body, 200, warningHeader(warning))
  }
  if (action === 'series') return c.json(await timeSeries(deps, entry, session, query, within))
  if (action === 'histogram') return c.json(await numericHistogram(deps, entry, session, query, within))
  if (action === 'map') {
    const { body, warning } = await mapRecords(deps, entry, session, query, within)
    return c.json(body, 200, warningHeader(warning))
  }
  if (action === 'seek') {
    const { body, warning } = await listRecords(deps, entry, session, query, undefined, true, within)
    return c.json(body, 200, warningHeader(warning))
  }
  return unknownAction(action)
}

export const collectionRoutes = (deps: Deps) => {
  const app = new Hono<AdminEnv>()

  app.get('/:target', (c) => {
    const { entry, action } = resolveTarget(deps, c.req.param('target'))
    return listMethod(c, deps, entry, action, c.req.query())
  })

  // The list under a record: its parent's resource and key, and what is listed. A composite key has no such list.
  const underRecord = (c: Context<AdminEnv>) => {
    const { entry: parent } = resolveTarget(deps, c.req.param('parent')!)
    const { entry, action } = resolveTarget(deps, c.req.param('target')!)
    if (parent.keyTypes.length !== 1) throw notFound(`There is no list of ${entry.name} under ${parent.name}`)
    return { parent, entry, action, key: keyFromPath(c, parent) }
  }

  // GET /{parent}/{key}/{resource}: a list of the records that belong to a record, a filter the path spells out; or the
  // file of the record's document of that name, which no resource has
  app.get('/:parent/:key/:target', async (c) => {
    const document = deps.documents?.get(c.req.param('parent'))?.has(c.req.param('target'))
    if (document) {
      const parent = deps.registry.find(c.req.param('parent'))!
      return documentResponse(deps, parent, c.get('session'), keyFromPath(c, parent), c.req.param('target'))
    }
    const { parent, entry, action, key } = underRecord(c)
    return listMethod(c, deps, entry, action, c.req.query(), await belongingFilter(deps, entry, c.get('session'), parent, key))
  })

  app.post('/:parent/:key/:target', async (c) => {
    const { parent, entry, action, key } = underRecord(c)
    if (action === 'batchAggregates') {
      const within = await belongingFilter(deps, entry, c.get('session'), parent, key)
      const { body, warning } = await batchAggregates(deps, entry, c.get('session'), await c.req.json(), within)
      return c.json(body, 200, warningHeader(warning))
    }
    if (action !== 'search') return unknownAction(action)
    const body = parseParams(listParams, await c.req.json())
    const within = await belongingFilter(deps, entry, c.get('session'), parent, key)
    const { body: page, warning, token } = await listRecords(deps, entry, c.get('session'), body, searchFilterLength, false, within, asksLive(c))
    return c.json(page, 200, { ...warningHeader(warning), ...liveHeaders(token) })
  })

  app.post('/:target', async (c) => {
    const { entry, action } = resolveTarget(deps, c.req.param('target'))
    const session = c.get('session')
    // POST /{resource}:upload streams a file; every other method takes JSON
    if (action === 'upload') return c.json(await uploadFile(deps, entry, session, c.req.raw), 201)
    const body = await c.req.json()
    if (action === 'search') {
      const { body: page, warning, token } = await listRecords(deps, entry, session, body, searchFilterLength, false, undefined, asksLive(c))
      return c.json(page, 200, { ...warningHeader(warning), ...liveHeaders(token) })
    }
    if (action === 'batchAggregates') {
      const { body: read, warning } = await batchAggregates(deps, entry, session, body)
      return c.json(read, 200, warningHeader(warning))
    }
    if (action !== '') return unknownAction(action)
    const created = await runWrite(deps, entry, session, { operation: 'create', body })
    const key = entry.model.primaryKey.map((name) => created.record[name] as string | number)
    // encodeKey already percent-encodes the parts of a composite key
    const location = `${deps.basePath}/${entry.name}/${key.length === 1 ? encodeURIComponent(String(key[0])) : encodeKey(key)}`
    const { minimal, applied } = returnPreference(c)
    const headers = { Location: location, ETag: created.etag, ...applied }
    return minimal ? new Response(null, { status: 201, headers }) : c.json({ ...created.record, etag: created.etag }, 201, headers)
  })

  return app
}
