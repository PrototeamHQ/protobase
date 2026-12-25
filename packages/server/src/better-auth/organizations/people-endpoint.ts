import { APIError, createAuthEndpoint, sessionMiddleware } from 'better-auth/api'
import { z } from 'zod'
import type { AppPeople } from './app-people'
import { sql } from 'kysely'
import { messages } from '../../locale/messages'
import { headersLocale } from '../../locale/request-locale'
import { acrossOrganizations } from '../../organization-scope/sign-in-organization'
import { storeSqlOf } from '../store/store-sql'
import { findMember, type AuthContext } from './store'

type UserRow = { id: string; name?: string | null; image?: string | null }

/** A member as everyone in the organization may see them: their user id, name and photo, never their address. */
export type Person = { id: string; name: string; image?: string }

/** The people of these users, by name; one without a name is shown by nothing else, so is left out. */
export const peopleOf = (users: readonly UserRow[]): Person[] =>
  users
    .flatMap((user) => (user.name ? [{ id: user.id, name: user.name, ...(user.image && { image: user.image }) }] : []))
    .sort((a, b) => a.name.localeCompare(b.name))

/**
 * `GET /organization/people`: the members of the organization the session works in, for every member of it, as
 * `{ people: Person[] }`, to show authors and offer mentions. The organization comes from the session alone, never
 * from the request, and someone who is not a member of it, a global role included, is refused.
 */
export const peopleEndpoint = createAuthEndpoint('/organization/people', { method: 'GET', use: [sessionMiddleware] }, async (ctx) => {
  const { adapter } = ctx.context
  const { user, session } = ctx.context.session
  const organizationId = (session as { activeOrganizationId?: string | null }).activeOrganizationId
  const member = organizationId ? await findMember(adapter, { organizationId, userId: user.id }) : undefined
  if (!organizationId || !member) throw new APIError('FORBIDDEN', { code: 'NOT_A_MEMBER', message: 'Only the members of the organization you work in can see its people.' })
  const store = storeSqlOf(ctx.context as unknown as AuthContext)
  const users = store.table('user')
  const m = store.table('member').columns
  const { rows } = await acrossOrganizations("users are read with their membership of the session's organization, which the SQL names itself", () => sql<UserRow>`select u.id, u.${users.columns.name} as name, u.${users.columns.image} as image
    from ${users} u where exists (select from ${store.table('member')} m where m.${m.user_id} = u.id and m.${m.organization_id} = ${organizationId})`.execute(store.db))
  return ctx.json({ people: peopleOf(rows) })
})

const text = messages('better-auth/people')
const pageSize = 50
const idLength = 200
const maxIds = 100
// A JSON escape can take six characters for one ID character, plus quotes, commas and array brackets.
const idsJsonLength = maxIds * (idLength * 6 + 3) + 1
const pageQuery = z.object({
  q: z.string().max(100).optional(),
  after: z.string().min(1).max(idLength).optional(),
  ids: z.string().max(idsJsonLength).transform((value, ctx) => {
    try {
      return JSON.parse(value) as unknown
    } catch {
      ctx.addIssue({ code: 'custom', message: 'ids must be a JSON array' })
      return z.NEVER
    }
  }).pipe(z.array(z.string().min(1).max(idLength)).max(maxIds)).optional(),
})

/** The same directory route for a fresh app or its pinned organization, with bounded search and id lookups. */
export const appPeoplePlugin = (audience: AppPeople) => ({
  id: 'protobase-app-people' as const,
  endpoints: {
    peopleEndpoint: createAuthEndpoint('/organization/people', { method: 'GET', query: pageQuery, use: [sessionMiddleware] }, async (ctx) => {
      if (!(await audience.available())) throw new APIError('NOT_FOUND')
      const viewer = ctx.context.session.user.id
      if (!(await audience.has(viewer))) throw new APIError('FORBIDDEN', { code: 'NOT_A_MEMBER', message: text(headersLocale(ctx.headers))('denied') })
      const { ids, q, after } = ctx.query
      const rows = await audience.list({ ...(ids && { ids }), ...(q !== undefined && { q: q.trim() }), ...(after && { after }), limit: ids?.length ?? pageSize + 1 }, viewer)
      return ctx.json({
        people: peopleOf(ids ? rows : rows.slice(0, pageSize)),
        ...(ids === undefined && rows.length > pageSize && { next: rows[pageSize - 1]!.id }),
      }, { headers: { 'Cache-Control': 'no-store' } })
    }),
  },
})
