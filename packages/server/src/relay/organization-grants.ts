import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { tableSql } from '../changes/capture-sql'
import { channelName, joinedEvent } from './change-commands'
import { sharedChannel } from './organization-channels-sql'
import { peopleChannel } from './people-channel'
import { organizationsOf, type OrganizationMembers } from './organization-members'
import type { RelayCommand } from './relay-commands'
import { tenantChannels, type RelayModels } from './relay-models'

export const channelKeys = (channels: readonly string[]) => {
  const keys = new Map<string, Set<string>>()
  for (const channel of channels) {
    const slash = channel.indexOf('/')
    const name = channel.slice(0, slash)
    if (!keys.has(name)) keys.set(name, new Set())
    keys.get(name)!.add(channel.slice(slash + 1))
  }
  return new Map([...keys].map(([resource, ids]) => [resource, [...ids]]))
}

// Resolve keys in their native types and memberships by the auth store's user index, once for the whole batch.
// A recheck supplies current explicit memberships, so only shared channels may grant anyone else access.
export const organizationGrants = async (db: Db, models: RelayModels, store: OrganizationMembers, channels: readonly string[], users: readonly string[], explicit?: Map<string, Set<string>>) => {
  const keys = channelKeys(channels)
  const scoped = new Set<string>()
  const reads = tenantChannels(models).flatMap(([name, model]) => {
    const ids = keys.get(name)
    if (!ids) return []
    scoped.add(name)
    const key = sql.id(model.fields[model.primaryKey[0]!]!.column)
    const tenant = sql.id(model.fields[model.tenant!]!.column)
    const listed = models.channels.get(name)!.listed
    const shared = explicit && listed?.tenant ? sharedChannel(listed) : sql`false`
    return [sql`select ${name}::text as resource, ${key}::text as channel, ${tenant}::text as organization, ${shared} as shared
      from ${sql.raw(tableSql(model))} where ${key} = any(${ids}) and ${tenant} is not null`]
  })
  const rows = reads.length ? (await sql<{ resource: string; channel: string; organization: string; shared: boolean }>`${sql.join(reads, sql` union all `)}`.execute(db)).rows : []
  const owners = new Map(rows.map((row) => [channelName(row.resource, row.channel), row]))
  const joined = await organizationsOf(db, store, [...new Set(users)])
  return (channel: string, user: string, organization?: string) => {
    const slash = channel.indexOf('/')
    const resource = channel.slice(0, slash)
    if (resource === peopleChannel) return Boolean(joined.get(user)?.includes(channel.slice(slash + 1)))
    const owner = owners.get(channel)
    if (explicit && !owner?.shared && !explicit.get(channel)?.has(user)) return false
    if (!scoped.has(resource)) return organization === undefined
    return owner !== undefined && (organization === undefined || owner.organization === organization) && Boolean(joined.get(user)?.includes(owner.organization))
  }
}

// A dispatch may have queued the grant before an organization removal. Check it when sending, including a
// joined notice split into another job. Removals always go through.
export const organizationCommands = async (db: Db, models: RelayModels, store: OrganizationMembers, commands: readonly RelayCommand[]) => {
  const grant = (command: RelayCommand) => command.kind === 'add' ? command.channel :
    command.kind === 'publish' && command.event === joinedEvent ? String(command.payload.channel) : undefined
  const channels = commands.flatMap((command) => grant(command) ?? [])
  if (!channels.length) return commands
  const allowed = await organizationGrants(db, models, store, channels, commands.flatMap((command) => command.users ?? []))
  return commands.flatMap((command): RelayCommand[] => {
    const channel = grant(command)
    if (!channel || !command.users) return [command]
    const users = command.users.filter((user) => allowed(channel, user))
    return users.length ? [{ ...command, users }] : []
  })
}
