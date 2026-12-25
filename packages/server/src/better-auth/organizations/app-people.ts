import { sql, type Kysely, type RawBuilder } from 'kysely'
import type { TenantValue } from '../../types'
import type { ResolvedNames } from '../names/resolve-names'
import { mayBeId } from '../store/store-reads'
import { withoutAppPlugins } from '../store/store-db'
import { roleNames } from '../store/active-admin'
import type { PinRead } from './kept-organizations'

export type PeoplePage = { q?: string; after?: string; ids?: readonly string[]; limit?: number; named?: boolean }

type Person = { id: string; name: string | null; image: string | null }

/** Whether an account's ban currently stands, using the auth store's resolved columns. */
export const notBanned = (banned: RawBuilder<unknown>, expires: RawBuilder<unknown>) =>
  sql`not (${banned} is true and (${expires} is null or ${expires} > now()))`

/** Grants on the account itself, even when the role column is nullable. */
export const hasAppRole = (role: RawBuilder<unknown>, roles: RawBuilder<unknown>) =>
  sql`${roleNames(sql`coalesce(${role}, '')`)} && ${roles}::text[]`

type Input = {
  names: ResolvedNames
  roles: readonly string[]
  uuidIds?: boolean
  db: () => Kysely<any>
  tenant?: TenantValue | undefined
  kept?: ResolvedNames | undefined
  pinned?: PinRead | undefined
}

const column = (alias: string, name: string) => sql.id(alias, name)

/** The people of an app with organizations off, as its auth store resolves them. */
export const appPeople = ({ names, roles, uuidIds, db, tenant, kept, pinned }: Input) => {
  const users = names.table('user')
  const { name, image, role, banned, ban_expires, email } = users.columns
  const member = kept?.tables.member
  const readDb = (trx?: Kysely<any>) => trx ? withoutAppPlugins(trx, "the app's people are resolved from its auth store") : db()
  const acceptsId = uuidIds ? (id: string) => mayBeId({ advanced: { database: { generateId: 'uuid' } } }, id) : (_id: string) => true
  const scope = async () => (await pinned?.())?.id ?? tenant

  const predicate = async (alias: string) => {
    const pin = await pinned?.()
    const active = notBanned(column(alias, banned.name), column(alias, ban_expires.name))
    const grant = pin
      ? sql`exists (select from ${member!} m where ${column('m', member!.columns.organization_id!.name)} = ${pin.id}
          and ${column('m', member!.columns.user_id!.name)} = ${column(alias, 'id')})`
      : hasAppRole(column(alias, role.name), sql.val(roles))
    return sql`${active} and ${grant}`
  }

  // Queries such as status lists already have a user id to check.
  const includes = async (id: RawBuilder<unknown>) =>
    sql`exists (select from ${users} p where p.id = ${id} and ${await predicate('p')})`

  const list = async ({ q = '', after, ids, limit = 50, named = false }: PeoplePage = {}, viewer?: string, trx?: Kysely<any>) => {
    const keys = ids?.filter(acceptsId)
    if (keys?.length === 0 || (after !== undefined && !acceptsId(after))) return []
    const nameColumn = column('u', name.name)
    const allowed = await predicate('u')
    const viewerAllowed = viewer === undefined ? sql`true` : await includes(sql.val(viewer))
    const selected = keys === undefined ? sql`` : sql`and u.id = any(${keys})`
    const contains = q === '' ? sql`` : sql`and ${nameColumn} ilike ${`%${q.replace(/[\\%_]/g, '\\$&')}%`}`
    const next = after === undefined ? sql`` : sql`and u.id > ${after}`
    const namedOnly = named || viewer !== undefined ? sql`and ${nameColumn} <> ''` : sql``
    const { rows } = await sql<Person>`select u.id::text as id, ${nameColumn} as name, ${column('u', image.name)} as image
      from ${users} u where ${allowed} and ${viewerAllowed} ${selected} ${contains} ${next} ${namedOnly} order by u.id limit ${limit}`.execute(readDb(trx))
    return rows
  }

  const eligible = async (ids: readonly string[], trx?: Kysely<any>) => {
    const keys = ids.filter(acceptsId)
    if (keys.length === 0) return []
    const allowed = await predicate('u')
    const { rows } = await sql<{ id: string }>`select u.id::text as id from ${users} u where u.id = any(${keys}) and ${allowed}`.execute(readDb(trx))
    return rows.map(({ id }) => id)
  }

  return {
    scope,
    acceptsId,
    includes,
    list,
    eligible,
    has: async (id: string) => {
      if (!acceptsId(id)) return false
      const allowed = await includes(sql.val(id))
      const { rows } = await sql<{ allowed: boolean }>`select ${allowed} as allowed`.execute(db())
      return rows[0]!.allowed
    },
    email: async (id: string) => {
      if (!acceptsId(id)) return
      const allowed = await predicate('u')
      const { rows } = await sql<{ email: string }>`select ${column('u', email.name)} as email from ${users} u where u.id = ${id} and ${allowed}`.execute(db())
      return rows[0]?.email
    },
  }
}

export type AppPeople = ReturnType<typeof appPeople>

/** The app's people while organizations are off, for a function or subscription. */
export type AppPeopleDirectory = {
  /** The tenant set by the app, or the organization it kept when organizations were turned off. */
  scope: AppPeople['scope']
  /** Finds which of these ids are currently in the audience, in one query. */
  eligible: (ids: readonly string[]) => Promise<string[]>
  /** A page in id order. To continue, pass its last id as `after`. The default page size is 50. */
  list: (options?: Omit<PeoplePage, 'named'>) => Promise<Person[]>
}

/** The bounded reads exposed to app code. */
export const appPeopleDirectory = ({ scope, eligible, list }: AppPeople): AppPeopleDirectory => ({
  scope,
  eligible: (ids) => eligible(ids),
  list: (options = {}) => list({ ...options, limit: Math.min(options.limit ?? 50, 250) }),
})
