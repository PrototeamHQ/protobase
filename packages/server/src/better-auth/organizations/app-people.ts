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
const hasAppRole = (role: RawBuilder<unknown>, roles: RawBuilder<unknown>) =>
  sql`${roleNames(sql`coalesce(${role}, '')`)} && ${roles}::text[]`

type AccountsInput = {
  names: ResolvedNames
  uuidIds?: boolean
  db: () => Kysely<any>
}

type Input = AccountsInput & {
  roles?: readonly string[] | undefined
  tenant?: TenantValue | undefined
  kept?: ResolvedNames | undefined
  pinned?: PinRead | undefined
}

const column = (alias: string, name: string) => sql.id(alias, name)

const accountRows = ({ names, uuidIds, db }: AccountsInput) => {
  const users = names.table('user')
  const { banned, ban_expires } = users.columns
  const acceptsId = uuidIds ? (id: string) => mayBeId({ advanced: { database: { generateId: 'uuid' } } }, id) : (_id: string) => true
  const readDb = (trx?: Kysely<any>) => trx ? withoutAppPlugins(trx, "the app's people are resolved from its auth store") : db()
  const active = (alias: string) => notBanned(column(alias, banned.name), column(alias, ban_expires.name))
  const idsWhere = (predicate: (alias: string) => RawBuilder<unknown> | Promise<RawBuilder<unknown>>) => async (ids: readonly string[], trx?: Kysely<any>) => {
    const keys = ids.filter(acceptsId)
    if (keys.length === 0) return []
    const { rows } = await sql<{ id: string }>`select u.id::text as id from ${users} u where u.id = any(${keys}) and ${await predicate('u')}`.execute(readDb(trx))
    return rows.map(({ id }) => id)
  }
  return { users, acceptsId, readDb, active, idsWhere }
}

/** Existing accounts with no standing ban, regardless of which roles the app chose for its directory. */
export const activeAccountIds = (input: AccountsInput) => {
  const { active, idsWhere } = accountRows(input)
  return idsWhere(active)
}

/** The people of an app with organizations off, as its auth store resolves them. */
export const appPeople = ({ roles, tenant, kept, pinned, ...accounts }: Input) => {
  const { users, acceptsId, readDb, active, idsWhere } = accountRows(accounts)
  const { name, image, role, email } = users.columns
  const member = kept?.tables.member
  const scope = async () => (await pinned?.())?.id ?? tenant
  const available = async () => roles !== undefined || Boolean(await pinned?.())

  const predicate = async (alias: string) => {
    const pin = await pinned?.()
    const grant = pin
      ? sql`exists (select from ${member!} m where ${column('m', member!.columns.organization_id!.name)} = ${pin.id}
          and ${column('m', member!.columns.user_id!.name)} = ${column(alias, 'id')})`
      : roles ? hasAppRole(column(alias, role.name), sql.val(roles)) : sql`false`
    return sql`${active(alias)} and ${grant}`
  }

  // Queries such as status lists already have a user id to check.
  const includes = async (id: RawBuilder<unknown>) =>
    sql<boolean>`exists (select from ${users} p where p.id = ${id} and ${await predicate('p')})`

  const list = async ({ q = '', after, ids, limit = 50, named = false }: PeoplePage = {}, viewer?: string, order: 'id' | 'name' = 'id') => {
    const keys = ids?.filter(acceptsId)
    if (keys?.length === 0 || (after !== undefined && !acceptsId(after)) || (viewer !== undefined && !acceptsId(viewer))) return []
    const nameColumn = column('u', name.name)
    const allowed = await predicate('u')
    const viewerAllowed = viewer === undefined ? sql`true` : await includes(sql.val(viewer))
    const selected = keys === undefined ? sql`` : sql`and u.id = any(${keys})`
    const words = q.trim().split(/\s+/).filter(Boolean)
    const contains = sql.join(words.map((word) => sql`and ${nameColumn} ilike ${`%${word.replace(/[\\%_]/g, '\\$&')}%`}`), sql` `)
    const next = after === undefined ? sql`` : sql`and u.id > ${after}`
    const namedOnly = named || viewer !== undefined ? sql`and ${nameColumn} <> ''` : sql``
    const sort = order === 'name' ? sql`${nameColumn}, u.id` : sql`u.id`
    const { rows } = await sql<Person>`select u.id::text as id, ${nameColumn} as name, ${column('u', image.name)} as image
      from ${users} u where ${allowed} and ${viewerAllowed} ${selected} ${contains} ${next} ${namedOnly} order by ${sort} limit ${limit}`.execute(readDb())
    return rows
  }

  return {
    scope,
    available,
    acceptsId,
    includes,
    list,
    searchNames: (q: string, limit: number) => list({ q, limit, named: true }, undefined, 'name'),
    eligible: idsWhere(predicate),
    has: async (id: string) => {
      if (!acceptsId(id)) return false
      const allowed = await includes(sql.val(id))
      const { rows } = await sql<{ allowed: boolean }>`select ${allowed} as allowed`.execute(readDb())
      return rows[0]!.allowed
    },
    email: async (id: string) => {
      if (!acceptsId(id)) return
      const allowed = await predicate('u')
      const { rows } = await sql<{ email: string }>`select ${column('u', email.name)} as email from ${users} u where u.id = ${id} and ${allowed}`.execute(readDb())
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
const directory = ({ scope, eligible, list }: AppPeople): AppPeopleDirectory => ({
  scope,
  eligible: (ids) => eligible(ids),
  list: (options = {}) => list({ ...options, limit: Math.min(options.limit ?? 50, 250) }),
})

/** A directory is available only for declared roles or an actual pinned organization. */
export const appPeopleDirectory = async (people: AppPeople | undefined): Promise<AppPeopleDirectory | undefined> =>
  people && await people.available() ? directory(people) : undefined
