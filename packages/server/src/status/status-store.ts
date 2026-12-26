import type { PersonStatus, StatusInput } from '@protobase/schema/internal'
import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { qualified } from '../notifications/schema-sql'
import type { StatusNames } from './options'
import type { AppPeople } from '../better-auth/organizations/app-people'
import type { BuiltInTables } from '../better-auth/names/modules'
import type { ResolvedTable } from '../better-auth/names/resolve-names'

/** Where statuses live and who can see them, from organization membership or the app's people. */
export type StatusTables = { statuses: StatusNames; acceptsId: (id: string) => boolean } &
  ({ members: ResolvedTable<BuiltInTables['member']> } | { people: AppPeople })

export type StatusPage = { ids?: readonly string[] | undefined; after?: string | undefined }
export const statusPageSize = 50

type Row = { user_id: string; availability: PersonStatus['availability']; text: string | null; clears_at: Date | null }

const statusOf = (row: Row): PersonStatus => ({ userId: String(row.user_id), availability: row.availability, text: row.text, clearsAt: row.clears_at?.toISOString() ?? null })

// A status holds until its clear time: a passed one reads as none, whether or not its row is still there.
const holds = sql`(clears_at is null or clears_at > now())`

/** The person's own status, as it holds now; `undefined` when they have none. */
export const ownStatus = async (db: Db, tables: StatusTables, userId: string) => {
  const statuses = sql.raw(qualified(tables.statuses))
  const { rows } = await sql<Row>`select user_id, availability, text, clears_at from ${statuses} where user_id = ${userId} and ${holds}`.execute(db)
  return rows[0] && statusOf(rows[0])
}

const sharesOrganization = (members: ResolvedTable<BuiltInTables['member']>, viewerId: string) => {
  const { organization_id, user_id } = members.columns
  return sql`exists (select from ${members} own join ${members} other on other.${organization_id} = own.${organization_id}
      where own.${user_id} = ${viewerId} and other.${user_id} = s.user_id)`
}

/** The statuses that hold now and that the caller may see, including their own when they have one. */
export const visibleStatuses = async (db: Db, tables: StatusTables, viewerId: string, page?: StatusPage) => {
  const statuses = sql.raw(qualified(tables.statuses))
  const ids = page?.ids?.filter(tables.acceptsId)
  const after = page?.after
  if (!tables.acceptsId(viewerId) || ids?.length === 0 || (after !== undefined && !tables.acceptsId(after))) return []
  const visible = 'people' in tables
    ? sql`${await tables.people.includes(sql.ref('s.user_id'))} and ${await tables.people.includes(sql.val(viewerId))}`
    : sharesOrganization(tables.members, viewerId)
  const selected = ids === undefined ? sql`` : sql` and s.user_id = any(${ids})`
  const next = after === undefined ? sql`` : sql` and s.user_id > ${after}`
  const limit = page ? sql` limit ${ids?.length ?? statusPageSize + 1}` : sql``
  const { rows } = await sql<Row>`select s.user_id, s.availability, s.text, s.clears_at from ${statuses} s
    where ${holds} and ${visible}${selected}${next}
    order by s.user_id${limit}`.execute(db)
  return rows.map(statusOf)
}

/** Sets the person's status, replacing the one they had; one that says nothing, automatic without a text, clears it. */
export const setStatus = async (db: Db, tables: StatusTables, userId: string, input: StatusInput) => {
  if (input.availability === 'automatic' && input.text === null) return clearStatus(db, tables, userId)
  const statuses = sql.raw(qualified(tables.statuses))
  await sql`insert into ${statuses} (user_id, availability, text, clears_at, updated_at) values (${userId}, ${input.availability}, ${input.text}, ${input.clearsAt}, now())
    on conflict (user_id) do update set availability = excluded.availability, text = excluded.text, clears_at = excluded.clears_at, updated_at = excluded.updated_at`.execute(db)
}

/** Clears the person's status, whether or not they had one. */
export const clearStatus = async (db: Db, tables: StatusTables, userId: string) => {
  await sql`delete from ${sql.raw(qualified(tables.statuses))} where user_id = ${userId}`.execute(db)
}
