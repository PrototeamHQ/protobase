import { Hono } from 'hono'
import { ifNoneMatchSatisfied } from '../etag'
import { acceptedTags } from '../locale/request-locale'
import type { Meta } from '../meta'
import { notFound } from '../problem'
import type { AdminEnv } from '../types'

export const metaRoutes = (meta: Meta) => {
  const app = new Hono<AdminEnv>()
  app.get('/', async (c) => {
    const { body, etag } = await meta.forCaller(c.get('session'), acceptedTags(c.req.header('accept-language') ?? ''))
    const headers = { ETag: etag, 'Cache-Control': 'no-cache' }
    const given = c.req.header('if-none-match')
    if (given && ifNoneMatchSatisfied(given, etag)) return new Response(null, { status: 304, headers })
    return c.json(body, 200, headers)
  })
  // One namespace of the app's texts in the reader's language, all of it, for the app's own components
  app.get('/texts/:namespace', (c) => {
    const namespace = c.req.param('namespace')
    const texts = meta.namespace(namespace, acceptedTags(c.req.header('accept-language') ?? ''))
    if (!texts) throw notFound(`The app's texts have no namespace "${namespace}"`)
    return c.json(texts, 200, { 'Cache-Control': 'no-cache', Vary: 'Accept-Language' })
  })
  return app
}
