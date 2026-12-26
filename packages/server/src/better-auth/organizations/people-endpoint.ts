import { APIError, createAuthEndpoint, sessionMiddleware } from 'better-auth/api'
import { sql } from 'kysely'
import { acrossOrganizations } from '../../organization-scope/sign-in-organization'
import { mayBeId } from '../store/store-reads'
import { storeSqlOf } from '../store/store-sql'
import { peopleNameMatches, peoplePageQuery, peoplePageSize } from './people-page'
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
export const peopleEndpoint = createAuthEndpoint('/organization/people', { method: 'GET', query: peoplePageQuery, use: [sessionMiddleware] }, async (ctx) => {
  const { adapter } = ctx.context
  const { user, session } = ctx.context.session
  const organizationId = (session as { activeOrganizationId?: string | null }).activeOrganizationId
  const member = organizationId ? await findMember(adapter, { organizationId, userId: user.id }) : undefined
  if (!organizationId || !member) throw new APIError('FORBIDDEN', { code: 'NOT_A_MEMBER', message: 'Only the members of the organization you work in can see its people.' })
  const store = storeSqlOf(ctx.context as unknown as AuthContext)
  const users = store.table('user')
  const m = store.table('member').columns
  const { page, q, ids, after } = ctx.query
  const paged = page !== undefined || q !== undefined || ids !== undefined || after !== undefined
  const keys = ids?.filter((id) => mayBeId(ctx.context.options, id))
  const headers = { 'Cache-Control': 'no-store' }
  if (keys?.length === 0 || (after !== undefined && !mayBeId(ctx.context.options, after))) return ctx.json({ people: [] }, { headers })
  const name = sql`u.${users.columns.name}`
  const narrow = sql`${keys === undefined ? sql`` : sql`and u.id = any(${keys})`}
    ${after === undefined ? sql`` : sql`and u.id > ${after}`}
    ${peopleNameMatches(name, q ?? '')}`
  const pageSql = paged ? sql`and ${name} <> '' ${narrow} order by u.id limit ${keys?.length ?? peoplePageSize + 1}` : sql``
  const { rows } = await acrossOrganizations("users are read with their membership of the session's organization, which the SQL names itself", () => sql<UserRow>`select u.id, ${name} as name, u.${users.columns.image} as image
    from ${users} u where exists (select from ${store.table('member')} m where m.${m.user_id} = u.id and m.${m.organization_id} = ${organizationId})${pageSql}`.execute(store.db))
  if (paged && ids === undefined && rows.length > peoplePageSize) {
    return ctx.json({ people: peopleOf(rows.slice(0, peoplePageSize)), next: rows[peoplePageSize - 1]!.id }, { headers })
  }
  return ctx.json({ people: peopleOf(rows) }, { headers })
})
