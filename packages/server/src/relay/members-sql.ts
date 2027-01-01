import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { quoteIdent, tableSql } from '../changes/capture-sql'
import { channelName } from './change-commands'
import type { MembersCommand } from './relay-commands'
import { channelKeys, organizationGrants } from './organization-grants'
import type { OrganizationMembers } from './organization-members'
import type { CoMembers } from './presence-commands'
import { listedCoMembers, listedMemberships, listedResources } from './realtime-members-reads'
import { realtimeMembersTable } from './realtime-members-sql'
import type { MembersModel, RelayModels } from './relay-models'

const column = (members: MembersModel, field: string) => sql.raw(quoteIdent(members.model.fields[field]!.column))

// A soft-deleted members record puts nobody in a channel.
const live = (members: MembersModel) => {
  const field = members.model.softDelete
  return field === undefined ? sql`true` : sql`${column(members, field)} is null`
}

/**
 * The channels with members that the person is in: one query for each channel resource with a members resource, whose
 * user column needs an index, and one of `realtime.members` for those whose records list their members.
 */
export const memberships = async (db: Db, models: RelayModels, user: string, store?: OrganizationMembers) => {
  const channels: string[] = []
  const listed = listedResources(models)
  if (listed.length > 0) {
    const { rows } = await listedMemberships(listed, user).execute(db)
    channels.push(...rows.map((row) => channelName(row.resource, row.channel)))
  }
  for (const [resource, { members }] of models.channels) {
    if (!members) continue
    const { rows } = await sql<{ channel: unknown }>`select distinct ${column(members, members.field)} as channel
      from ${sql.raw(tableSql(members.model))} where ${column(members, members.user)} = ${user} and ${live(members)}`.execute(db)
    channels.push(...rows.map((row) => channelName(resource, row.channel)))
  }
  if (!store) return channels
  const allowed = await organizationGrants(db, models, store, channels, [user])
  return channels.filter((channel) => allowed(channel, user))
}

const aliased = (alias: string, members: MembersModel, field: string) => sql.raw(`${alias}.${quoteIdent(members.model.fields[field]!.column)}`)

const liveAs = (alias: string, members: MembersModel) => {
  const field = members.model.softDelete
  return field === undefined ? sql`true` : sql`${aliased(alias, members, field)} is null`
}

/** A page of members of one record channel, using the members resource's channel index. */
export const channelMemberPage = (members: MembersModel, key: unknown, after: string | undefined, limit: number) => {
  const user = aliased('m', members, members.user)
  const channel = aliased('m', members, members.field)
  const next = after === undefined ? sql`` : sql`and ${user} > ${after}`
  return sql<{ user: string }>`select ${user}::text as "user" from ${sql.raw(tableSql(members.model))} m
    where ${channel} = ${key} and ${user} is not null and ${liveAs('m', members)} ${next}
    group by ${user} order by ${user} limit ${limit}`
}

/** Everyone a members resource puts in these channels of `resource`, using its channel index. */
export const channelMembers = (resource: string, members: MembersModel, keys: readonly string[]) =>
  sql`select distinct ${resource}::text as resource, ${column(members, members.field)}::text as channel, ${column(members, members.user)}::text as "user"
    from ${sql.raw(tableSql(members.model))} where ${column(members, members.field)} = any(${keys}) and ${column(members, members.user)} is not null and ${live(members)}`

const listedMembershipsOf = (resources: readonly string[], users: readonly string[], keys?: readonly string[]) =>
  sql`select resource, channel_key as channel, user_id as "user" from ${sql.raw(realtimeMembersTable)} where user_id = any(${users}::text[]) and resource = any(${resources}::text[])
    ${keys ? sql`and channel_key = any(${keys}::text[])` : sql``}`

/** Channels explicitly listing anyone in this batch, by the index on user id in each members table. */
export const membershipsOf = async (db: Db, models: RelayModels, users: readonly string[], keys?: ReadonlyMap<string, readonly string[]>) => {
  const found = new Map<string, Set<string>>()
  const listed = listedResources(models)
  const listedReads = keys
    ? listed.filter((resource) => keys.has(resource)).map((resource) => listedMembershipsOf([resource], users, keys.get(resource)))
    : listed.length ? [listedMembershipsOf(listed, users)] : []
  const pairs = [
    ...listedReads,
    ...[...models.channels].flatMap(([resource, { members }]) => {
      if (!members || (keys && !keys.has(resource))) return []
      const selected = keys ? sql`and ${column(members, members.field)} = any(${keys.get(resource)})` : sql``
      return [sql`select distinct ${resource}::text as resource, ${column(members, members.field)}::text as channel, ${column(members, members.user)}::text as "user"
        from ${sql.raw(tableSql(members.model))} where ${column(members, members.user)} = any(${users}) and ${live(members)} ${selected}`]
    }),
  ]
  if (!users.length || !pairs.length) return found
  const { rows } = await sql<{ resource: string; channel: string; user: string }>`${sql.join(pairs, sql` union all `)}`.execute(db)
  for (const { resource, channel, user } of rows) {
    const name = channelName(resource, channel)
    if (!found.has(name)) found.set(name, new Set())
    found.get(name)!.add(user)
  }
  return found
}

/** Current ticket grants for a delayed check of withdrawals, including channels now shared with the organization. */
export const currentChannelGrants = async (db: Db, models: RelayModels, store: OrganizationMembers | undefined, removals: readonly MembersCommand[]) => {
  const users = [...new Set(removals.flatMap(({ users }) => users))]
  const channels = removals.map(({ channel }) => channel)
  const explicit = await membershipsOf(db, models, users, channelKeys(channels))
  if (!store) return explicit
  const allowed = await organizationGrants(db, models, store, channels, users, explicit)
  const grants = new Map<string, Set<string>>()
  for (const { channel, users } of removals) {
    const kept = grants.get(channel) ?? new Set<string>()
    for (const user of users) if (allowed(channel, user)) kept.add(user)
    grants.set(channel, kept)
  }
  return grants
}

/**
 * By person, everyone who shares a channel with members with them, themselves included, in one query over every
 * members table and `realtime.members`, in the caller's transaction: who hears of their presence. Its user and
 * relation columns need indexes.
 */
export const coMembers = async (db: Db, models: RelayModels, people: readonly string[]): Promise<CoMembers> => {
  const found: CoMembers = new Map()
  const tables = [...models.channels.values()].flatMap(({ members }) => (members ? [members] : []))
  const listed = listedResources(models)
  if (people.length === 0 || (tables.length === 0 && listed.length === 0)) return found
  const pairs = [...(listed.length > 0 ? [listedCoMembers(listed, people)] : []), ...tables.map(
    (members) => sql`select ${aliased('a', members, members.user)}::text as person, ${aliased('b', members, members.user)}::text as other
      from ${sql.raw(tableSql(members.model))} a join ${sql.raw(tableSql(members.model))} b on ${aliased('b', members, members.field)} = ${aliased('a', members, members.field)}
      where ${aliased('a', members, members.user)} = any(${people}) and ${liveAs('a', members)} and ${liveAs('b', members)}`,
  )]
  const { rows } = await sql<{ person: string; other: string }>`${sql.join(pairs, sql` union `)}`.execute(db)
  for (const row of rows) found.set(row.person, [...(found.get(row.person) ?? []), row.other])
  return found
}
