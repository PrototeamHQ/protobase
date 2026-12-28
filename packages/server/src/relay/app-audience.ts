import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { AppPeople } from '../better-auth/organizations/app-people'
import { tableSql } from '../changes/capture-sql'
import type { ResourceChange } from '../changes/resource-change'
import { channelName, joinedCommand, listedCommands, reachesOrganization } from './change-commands'
import { usersInGroups } from './command-users'
import { channelMemberPage, membershipsOf } from './members-sql'
import { appChannels, appFormerChannels } from './organization-channels-sql'
import { organizationPeopleChannel } from './people-channel'
import type { PresenceAudience } from './presence-commands'
import type { MembersCommand, RelayCommand } from './relay-commands'
import type { ListedModel, RelayModels } from './relay-models'

const audiencePageSize = 250

/** An app-wide audience and the record channels that opt in to reaching it. */
export const appRelayAudience = (people: Pick<AppPeople, 'scope' | 'available' | 'eligible' | 'has' | 'list' | 'sessionUsers'>, models: RelayModels, app: string, db: Db) => {
  const resources = [...models.channels].flatMap(([resource, { listed }]): [string, ListedModel][] =>
    listed && (listed.tenant || listed.audience) ? [[resource, listed]] : [])
  const scope = async (caller?: Db) => {
    const tenant = await people.scope(caller)
    return { tenant, group: tenant === undefined ? app : String(tenant) }
  }

  // A tenant-bearing resource only contributes channels of this app's tenant when organizations are off.
  const scopedChannels = async (tx: Db, channels: readonly string[]) => {
    const { tenant } = await scope(tx)
    const keys = new Map<string, string[]>()
    const allowed = new Set<string>()
    for (const channel of channels) {
      const slash = channel.indexOf('/')
      const resource = channel.slice(0, slash)
      const model = models.channels.get(resource)?.model
      if (!model?.tenant) allowed.add(channel)
      else keys.set(resource, [...(keys.get(resource) ?? []), channel.slice(slash + 1)])
    }
    const reads = [...keys].map(([resource, ids]) => {
      const model = models.channels.get(resource)!.model!
      const key = sql.id(model.fields[model.primaryKey[0]!]!.column)
      const field = sql.id(model.fields[model.tenant!]!.column)
      return sql`select ${resource}::text as resource, ${key}::text as channel from ${sql.raw(tableSql(model))}
        where ${key} = any(${ids}) and ${tenant === undefined ? sql`${field} is null` : sql`${field} = ${tenant}`}`
    })
    if (reads.length) {
      const { rows } = await sql<{ resource: string; channel: string }>`${sql.join(reads, sql` union all `)}`.execute(tx)
      for (const row of rows) allowed.add(channelName(row.resource, row.channel))
    }
    return allowed
  }

  const sharedChannels = async (tx: Db, tenant: Awaited<ReturnType<AppPeople['scope']>>, group: string, keys?: ReadonlyMap<string, readonly string[]>) => {
    const selected = keys ? resources.filter(([resource]) => keys.has(resource)) : resources
    const rows = selected.length ? (await appChannels(selected, group, tenant, keys).execute(tx)).rows : []
    return [organizationPeopleChannel(group), ...rows.map((row) => channelName(row.resource, row.channel))]
  }

  const explicitChannels = async (tx: Db, users: readonly string[], keys?: ReadonlyMap<string, readonly string[]>) => {
    const listed = await membershipsOf(tx, models, users, keys)
    const allowed = await scopedChannels(tx, [...listed.keys()])
    return new Map([...listed].filter(([channel]) => allowed.has(channel)))
  }

  /** Current grants for the channels and people a removal from the original queue named. */
  const currentGrants = async (tx: Db, commands: readonly MembersCommand[]) => {
    const known = new Map<string, Set<string>>()
    const users = await people.eligible([...new Set(commands.flatMap(({ users }) => users))], tx)
    if (!users.length) return known
    const eligible = new Set(users)
    const keys = new Map<string, string[]>()
    for (const { channel } of commands) {
      const slash = channel.indexOf('/')
      const resource = channel.slice(0, slash)
      if (models.channels.has(resource)) keys.set(resource, [...(keys.get(resource) ?? []), channel.slice(slash + 1)])
    }
    const { tenant, group } = await scope(tx)
    const shared = new Set(await sharedChannels(tx, tenant, group, keys))
    const explicit = await explicitChannels(tx, users, keys)
    for (const { channel, users } of commands) {
      const all = shared.has(channel)
      const listed = explicit.get(channel)
      const holders = known.get(channel) ?? new Set<string>()
      for (const user of users) if (eligible.has(user) && (all || listed?.has(user))) holders.add(user)
      known.set(channel, holders)
    }
    return known
  }

  /** Reconcile an ordered access change against the same channels a sign-in ticket would grant today. */
  const reconcile = async (tx: Db, users: readonly string[], id: string) => {
    const current = new Set(await people.eligible(users, tx))
    const added = users.filter((user) => current.has(user))
    const removed = users.filter((user) => !current.has(user))
    const { tenant, group } = await scope(tx)
    const explicit = await explicitChannels(tx, users)
    const batches = (kind: 'add' | 'remove', channel: string, ids: readonly string[]) =>
      usersInGroups(ids).flatMap((users, batch) => {
        const command = { kind, channel, users } satisfies MembersCommand
        return kind === 'add' ? [command, joinedCommand(`${id}:${batch}`, command)] : [command]
      })
    const commands = async function* (): AsyncGenerator<RelayCommand[]> {
      if (removed.length !== 0) {
        yield batches('remove', organizationPeopleChannel(group), removed)
        // A shared record may have become private since these sockets joined. Visit these records by key so a
        // membership change never keeps an obsolete grant, even when the channel's own update is queued after it.
        for (const [resource, listed] of resources) {
          let cursor: string | undefined
          for (;;) {
            const { rows } = await appFormerChannels(listed, tenant, cursor, audiencePageSize).execute(tx)
            for (const { channel } of rows) yield batches('remove', channelName(resource, channel), removed)
            if (rows.length < audiencePageSize) break
            cursor = rows.at(-1)!.channel
          }
        }
      }
      for (const [channel, named] of explicit) {
        yield batches('remove', channel, removed.filter((user) => named.has(user)))
      }
      const grants = new Map<string, readonly string[]>()
      if (added.length !== 0) for (const channel of await sharedChannels(tx, tenant, group)) grants.set(channel, added)
      for (const [channel, named] of explicit) {
        if (!grants.has(channel)) grants.set(channel, added.filter((user) => named.has(user)))
      }
      for (const [channel, holders] of grants) yield batches('add', channel, holders)
    }
    return { removed, channel: organizationPeopleChannel(group), commands: commands() }
  }

  return {
    available: people.available,
    has: people.has,
    eligible: people.eligible,
    scopedChannels,
    currentGrants,
    channels: async () => {
      const { group, tenant } = await scope()
      return sharedChannels(db, tenant, group)
    },
    reconcile,
    presence: async (tx: Db, ids: readonly string[]): Promise<PresenceAudience> => {
      const { group } = await scope(tx)
      const present = await people.eligible(ids, tx)
      return { coMembers: new Map(), organizations: new Map(present.map((id) => [id, [group]])) }
    },
    // Only a channel changing into or out of app-wide membership needs to read the audience.
    // Page through ids and enqueue each page inside the dispatch's transaction.
    moveChannel: async (tx: Db, change: ResourceChange, queue: (tx: Db, commands: readonly RelayCommand[]) => Promise<void>) => {
      const channel = models.channels.get(change.resource)
      const listed = channel?.listed
      const model = channel?.model
      const tenantField = model?.tenant
      if (!listed && (!channel?.members || tenantField === undefined)) return false
      const { tenant, group } = await scope(tx)
      const own = (row: ResourceChange['before']) => {
        if (!row || tenantField === undefined) return row
        const held = row[tenantField]
        return (tenant === undefined ? held == null : held != null && String(held) === String(tenant)) ? row : undefined
      }
      const before = own(change.before)
      const after = own(change.after)
      if (!listed) {
        if (!change.before || !change.after || Boolean(before) === Boolean(after)) return false
        const key = (after ?? before)![model!.primaryKey[0]!]
        const name = channelName(change.resource, key)
        const kind = after ? 'add' : 'remove'
        if (kind === 'add' && !(await scopedChannels(tx, [name])).has(name)) return false
        let cursor: string | undefined
        for (;;) {
          const { rows } = await channelMemberPage(channel!.members!, key, cursor, audiencePageSize).execute(tx)
          const ids = rows.map(({ user }) => user)
          const users = kind === 'add' ? await people.eligible(ids, tx) : ids
          if (users.length) {
            const command = { kind, channel: name, users } satisfies MembersCommand
            await queue(tx, kind === 'add' ? [command, joinedCommand(`${change.sequence}:${ids[0]!}`, command)] : [command])
          }
          if (rows.length < audiencePageSize) break
          cursor = ids.at(-1)!
        }
        return false
      }
      if (![before, after].some((row) => row && reachesOrganization(listed, row))) {
        if (before === change.before && after === change.after) return false
        const { moved } = listedCommands(models, { ...change, before, after } as ResourceChange, new Map(), new Map(), group)
        const added = new Set(await people.eligible(moved.flatMap((command) => command.kind === 'add' ? command.users : []), tx))
        await queue(tx, moved.flatMap((command): RelayCommand[] => {
          if (command.kind === 'remove') return [command]
          const users = command.users.filter((id) => added.has(id))
          const add = { ...command, users }
          return users.length ? [add, joinedCommand(change.sequence, add)] : []
        }))
        return true
      }
      // An ordinary update of an app-wide channel leaves every membership as it is.
      const key = listed.model.primaryKey[0]!
      if (change.operation === 'update' && before && after && before[key] === after[key] && reachesOrganization(listed, before) && reachesOrganization(listed, after)) return true
      const narrowed = { ...change, before, after } as ResourceChange
      // Once the channel leaves scope, an account's own recheck can no longer find it. Revoke its old grants
      // for session holders even when they also lost eligibility before this dispatch ran.
      const leftTenant = before && change.after && !after
      let cursor: string | undefined
      for (;;) {
        const page = leftTenant ? await people.sessionUsers(cursor, audiencePageSize, tx) :
          (await people.list({ ...(cursor !== undefined && { after: cursor }), limit: audiencePageSize }, undefined, tx)).map(({ id }) => id)
        if (page.length === 0) break
        const ids = new Set(page)
        const audience = new Map([[group, page]])
        const { moved, gone } = listedCommands(models, narrowed, audience, new Map(), group)
        const commands = [...gone, ...moved].filter((command) => command.channel !== organizationPeopleChannel(group))
          .map((command) => ({ ...command, users: command.users.filter((id) => ids.has(id)) }))
          .filter(({ users }) => users.length > 0)
        await queue(tx, commands.flatMap((command): RelayCommand[] =>
          command.kind === 'add' ? [command, joinedCommand(change.sequence + ':' + page[0]!, command)] : [command],
        ))
        if (page.length < audiencePageSize) break
        cursor = page.at(-1)!
      }
      return true
    },
  }
}

export type AppRelayAudience = ReturnType<typeof appRelayAudience>
