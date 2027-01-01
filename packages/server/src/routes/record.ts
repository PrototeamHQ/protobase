import { Hono, type Context } from 'hono'
import type { Deps } from '../deps'
import { keyFromPath } from '../key'
import { pickFields } from '../rows'
import { readRecord } from '../read-service'
import type { Entry } from '../registry'
import { revealField } from '../reveal-service'
import type { AdminEnv } from '../types'
import { runWrite } from '../write-pipeline'
import { notFound } from '../problem'
import { resolveTarget } from './target'
import { returnPreference } from './preferences'
import { asksLive } from '../live/token/live-preference'
import { liveHeaders } from '../live/token/live-headers'
import { auditOrigin } from '../audit/origin'
import { readHistory } from '../history/read-history'
import { mentionable } from '../comments/mentionable'
import { postComment } from '../comments/post-comment'
import { readComments } from '../comments/read-comments'
import { generateField } from '../ai/generate-route'
import { actionBody } from '../action-body'
import { runCreateAction } from '../create-action'
import { runUpdateAction } from '../update-action'
import { createdLocation } from './created-location'
import { readRecordCalls, watchRecordCalls } from '../calls/record-calls'
import { readRecordSync } from '../sync/record-sync'
import { settleRecord } from '../sync/settle-record'

export const recordRoutes = (deps: Deps) => {
  const app = new Hono<AdminEnv>()

  app.get('/:resource/:key', async (c) => {
    const { entry } = resolveTarget(deps, c.req.param('resource'))
    // GET /{resource}/{key}:history: the record's changes, newest first
    if (c.req.param('key').endsWith(':history')) return c.json(await readHistory(deps, entry, c.get('session'), keyFromPath(c, entry, ':history'), c.req.query()))
    // GET /{resource}/{key}:sync: the record's changes that the system it is synced with does not have yet
    if (c.req.param('key').endsWith(':sync')) return c.json(await readRecordSync(deps, entry, c.get('session'), keyFromPath(c, entry, ':sync')))
    // GET /{resource}/{key}:comments: the record's comments, newest first; :mentionable?q=: whom a comment may mention
    if (c.req.param('key').endsWith(':comments')) return c.json(await readComments(deps, entry, c.get('session'), keyFromPath(c, entry, ':comments'), c.req.query()))
    // GET /{resource}/{key}:calls: the record's calls, the one going on first; with ?watch=true, as they change
    if (c.req.param('key').endsWith(':calls')) {
      const key = keyFromPath(c, entry, ':calls')
      if (c.req.query('watch') === 'true') return watchRecordCalls(c, deps, entry, key)
      return c.json(await readRecordCalls(deps, entry, c.get('session'), key))
    }
    if (c.req.param('key').endsWith(':mentionable')) return c.json(await mentionable(deps, entry, c.get('session'), keyFromPath(c, entry, ':mentionable'), c.req.query()))
    // `fields` is checked against the caller's own readable fields
    const found = await readRecord(deps, entry, c.get('session'), keyFromPath(c, entry), c.req.query('show_deleted') === 'true', asksLive(c), c.req.query('fields'))
    return c.json({ ...pickFields(found.record, found.columns), etag: found.etag, permissions: found.permissions }, 200, { ETag: found.etag, ...liveHeaders(found.token) })
  })

  // POST /{resource}/{key}:reveal with `{ "field": "iban" }`: one sensitive value, published to the audit queue
  const reveal = async (c: Context<AdminEnv>, entry: Entry) => {
    const body: unknown = await c.req.json()
    const revealed = await revealField(deps, entry, c.get('session'), {
      key: keyFromPath(c, entry, ':reveal'),
      field: typeof body === 'object' && body !== null ? (body as { field?: unknown }).field : undefined,
      origin: auditOrigin(c.req.raw.headers),
    })
    return c.json(revealed, 200, { 'Cache-Control': 'no-store' })
  }

  // AIP-164: POST /{resource}/{key}:undelete
  app.post('/:resource/:key', async (c) => {
    const { entry } = resolveTarget(deps, c.req.param('resource'))
    if (c.req.param('key').endsWith(':reveal')) return reveal(c, entry)
    // POST /{resource}/{key}:comments with `{ "body": "...", "mentions": ["<user id>"] }`
    if (c.req.param('key').endsWith(':comments')) {
      const body: unknown = await c.req.json()
      return c.json(await postComment(deps, entry, c.get('session'), keyFromPath(c, entry, ':comments'), body, c.req.url), 201)
    }
    // POST /{resource}/{key}:settle with `{ "keep": { "<field>": "ours" }, "ignore": ["<field>"] }`: whose value of a change that waits for a person stays
    if (c.req.param('key').endsWith(':settle')) return c.json(await settleRecord(deps, entry, c.get('session'), keyFromPath(c, entry, ':settle'), await c.req.json()))
    // POST /{resource}/{key}:generate with `{ "action": "<name>" }`: the model writes the AI action's field
    if (c.req.param('key').endsWith(':generate')) {
      const generated = await generateField(deps, entry, c.get('session'), keyFromPath(c, entry, ':generate'), await c.req.json(), c.req.raw.signal)
      return c.json({ ...generated.record, etag: generated.etag }, 200, { ETag: generated.etag })
    }
    // POST /{resource}/{key}:create with `{ "action": "<name>", "inputs": { ... } }`: the create action's record, made as the caller
    if (c.req.param('key').endsWith(':create')) {
      const created = await runCreateAction(deps, entry, c.get('session'), keyFromPath(c, entry, ':create'), actionBody(await c.req.json(), 'create'))
      return c.json({ ...created.record, etag: created.etag }, 201, { Location: createdLocation(deps, created.entry, created.record), ETag: created.etag })
    }
    // POST /{resource}/{key}:update with `{ "action": "<name>", "inputs": { ... } }` and If-Match: the update action's write, as the caller
    if (c.req.param('key').endsWith(':update')) {
      const key = keyFromPath(c, entry, ':update')
      const updated = await runUpdateAction(deps, entry, c.get('session'), key, actionBody(await c.req.json(), 'update'), c.req.header('if-match') ?? null)
      return c.json({ ...updated.record, etag: updated.etag }, 200, { ETag: updated.etag })
    }
    if (!c.req.param('key').endsWith(':undelete')) throw notFound('There is no such method')
    const restored = await runWrite(deps, entry, c.get('session'), {
      operation: 'undelete',
      key: keyFromPath(c, entry, ':undelete'),
      ifMatch: c.req.header('if-match') ?? null,
    })
    const { minimal, applied } = returnPreference(c)
    const headers = { ETag: restored.etag, ...applied }
    return minimal ? new Response(null, { status: 204, headers }) : c.json({ ...restored.record, etag: restored.etag }, 200, headers)
  })

  app.patch('/:resource/:key', async (c) => {
    const { entry } = resolveTarget(deps, c.req.param('resource'))
    const updated = await runWrite(deps, entry, c.get('session'), {
      operation: 'update',
      key: keyFromPath(c, entry),
      body: await c.req.json(),
      ifMatch: c.req.header('if-match') ?? null,
    })
    const { minimal, applied } = returnPreference(c)
    const headers = { ETag: updated.etag, ...applied }
    return minimal ? new Response(null, { status: 204, headers }) : c.json({ ...updated.record, etag: updated.etag }, 200, headers)
  })

  app.delete('/:resource/:key', async (c) => {
    const { entry } = resolveTarget(deps, c.req.param('resource'))
    const deleted = await runWrite(deps, entry, c.get('session'), {
      operation: 'delete',
      key: keyFromPath(c, entry),
      ifMatch: c.req.header('if-match') ?? null,
    })
    const preference = c.req.header('prefer') ?? ''
    return /return=representation/.test(preference)
      ? c.json(deleted.record, 200, { 'Preference-Applied': 'return=representation' })
      : new Response(null, { status: 204 })
  })

  return app
}
