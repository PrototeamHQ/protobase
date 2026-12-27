import { Hono } from 'hono'
import { outsideClient } from '../auth/token-session'
import type { Db } from '@protobase/query'
import type { Locale } from '@protobase/schema/internal'
import { messages } from '../locale/messages'
import { requestLocale } from '../locale/request-locale'
import { badRequest, forbidden } from '../problem'
import { ownSignInUser } from '../notifications/caller'
import { jsonBody, jsonOnly, limitedBody } from '../notifications/history-request'
import type { AdminEnv, Session } from '../types'
import { statusInput } from './status-input'
import { clearStatus, ownStatus, setStatus, statusPageSize, visibleStatuses, type StatusTables } from './status-store'

// Each answer is one person's view at a path that is the same for everyone: no cache may keep it.
const noStore = { 'Cache-Control': 'no-store' }
const text = messages('status')

// A visitor, or an outside app acting for the user, sees no one's status.
const viewerOf = (session: Session) => (session.anonymous || outsideClient(session) ? undefined : String(session.user.id))

/**
 * The status endpoints, mounted at `statusPath` behind the API's authenticator: `GET /` the caller's own status,
 * `PUT /` sets it, `DELETE /` clears it, and `GET /people` the statuses of everyone who shares an organization with
 * the caller, or the app's people with organizations off. The session names whose status to set. Only someone signed
 * in as themselves sets theirs (see `ownSignInUser`).
 */
export const statusRoutes = (db: Db, tables: StatusTables, locale?: Locale) => {
  const app = new Hono<AdminEnv>()
  const canSee = (user: string) => 'people' in tables ? tables.people.has(user) : Promise.resolve(true)

  app.get('/', async (c) => {
    const viewer = viewerOf(c.get('session'))
    const status = viewer === undefined ? undefined : await ownStatus(db, tables, viewer)
    return c.json({ status: status ?? null }, 200, noStore)
  })

  app.put('/', jsonOnly, limitedBody, async (c) => {
    const userId = ownSignInUser(c.get('session'), 'set their status')
    const input = statusInput(await jsonBody(c))
    if ((input.availability !== 'automatic' || input.text !== null) && !(await canSee(userId))) {
      throw forbidden('not-in-people-audience', text(requestLocale(locale, c.req.raw))('setDenied'))
    }
    await setStatus(db, tables, userId, input)
    return c.json({ status: (await ownStatus(db, tables, userId)) ?? null }, 200, noStore)
  })

  app.delete('/', async (c) => {
    await clearStatus(db, tables, ownSignInUser(c.get('session'), 'clear their status'))
    return c.body(null, 204)
  })

  app.get('/people', async (c) => {
    const viewer = viewerOf(c.get('session'))
    if (viewer === undefined) return c.json({ statuses: [] }, 200, noStore)
    const ids = c.req.queries('id')
    const after = c.req.query('after')
    const paged = 'people' in tables || c.req.query('page') === 'true' || ids !== undefined || after !== undefined
    if (ids && (ids.length > 100 || ids.some((id) => !id || id.length > 200))) throw badRequest('invalid-ids', 'Give up to 100 user ids')
    if (after !== undefined && (!after || after.length > 200)) throw badRequest('invalid-cursor', 'Give a user id as the cursor')
    const statuses = await visibleStatuses(db, tables, viewer, paged ? { ids, after } : undefined)
    if (paged && ids === undefined && statuses.length > statusPageSize) {
      return c.json({ statuses: statuses.slice(0, statusPageSize), next: statuses[statusPageSize - 1]!.userId }, 200, noStore)
    }
    return c.json({ statuses }, 200, noStore)
  })

  return app
}
