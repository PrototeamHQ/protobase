import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { tableSql } from '../changes/capture-sql'
import { channelName, joinedEvent } from './change-commands'
import { organizationsOf, type OrganizationMembers } from './organization-members'
import type { RelayCommand } from './relay-commands'
import { tenantChannels, type RelayModels } from './relay-models'

// Resolve keys in their native types and memberships by the auth store's user index, once for the whole batch.
// A missing channel or tenant never grants access.
export const organizationGrants = async (db: Db, models: RelayModels, store: OrganizationMembers, channels: readonly string[], users: readonly string[]) => {
  const keys = new Map<string, Set<string>>()
  for (const channel of channels) {
    const slash = channel.indexOf('/')
    const name = channel.slice(0, slash)
    if (!keys.has(name)) keys.set(name, new Set())
    keys.get(name)!.add(channel.slice(slash + 1))
  }
  const scoped = new Set<string>()
  const reads = tenantChannels(models).flatMap(([name, model]) => {
    const ids = keys.get(name)
    if (!ids) return []
    scoped.add(name)
    const key = sql.id(model.fields[model.primaryKey[0]!]!.column)
    const tenant = sql.id(model.fields[model.tenant!]!.column)
    return [sql`select ${name}::text as resource, ${key}::text as channel, ${tenant}::text as organization
      from ${sql.raw(tableSql(model))} where ${key} = any(${[...ids]}) and ${tenant} is not null`]
  })
  if (!reads.length) return (_channel: string, _user: string, organization?: string) => organization === undefined
  const { rows } = await sql<{ resource: string; channel: string; organization: string }>`${sql.join(reads, sql` union all `)}`.execute(db)
  const owners = new Map(rows.map((row) => [channelName(row.resource, row.channel), row.organization]))
  const joined = await organizationsOf(db, store, [...new Set(users)])
  return (channel: string, user: string, organization?: string) => {
    if (!scoped.has(channel.slice(0, channel.indexOf('/')))) return organization === undefined
    const owner = owners.get(channel)
    return owner !== undefined && (organization === undefined || owner === organization) && Boolean(joined.get(user)?.includes(owner))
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
