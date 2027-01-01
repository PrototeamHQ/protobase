import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ResourceChange } from '../changes/resource-change'
import { changesOrganization, channelName, type Transfers } from './change-commands'
import { channelMembers } from './members-sql'
import { organizationsOf, type OrganizationMembers } from './organization-members'
import type { RelayModels } from './relay-models'

/**
 * What a batch's channel records that moved to another organization need to settle who stays: the people their members
 * resources put in them, by its channel index, and the organizations of everyone they name, by the member table's
 * user index, each read once for the batch. Reads nothing when no record moved.
 */
export const organizationTransfers = async (db: Db, models: RelayModels, store: OrganizationMembers, changes: readonly ResourceChange[]): Promise<Transfers> => {
  const moved = changes.flatMap((change) => {
    const channel = models.channels.get(change.resource)
    return channel && changesOrganization(channel.model, change) ? [{ channel, change }] : []
  })
  const keys = new Map<string, Set<string>>()
  for (const { channel, change } of moved) {
    if (!channel.members) continue
    if (!keys.has(change.resource)) keys.set(change.resource, new Set())
    keys.get(change.resource)!.add(String(change.after![channel.model!.primaryKey[0]!]))
  }
  const reads = [...keys].map(([resource, ids]) => channelMembers(resource, models.channels.get(resource)!.members!, [...ids]))
  const members = new Map<string, string[]>()
  if (reads.length) {
    const { rows } = await sql<{ resource: string; channel: string; user: string }>`${sql.join(reads, sql` union all `)}`.execute(db)
    for (const { resource, channel, user } of rows) {
      const name = channelName(resource, channel)
      if (!members.has(name)) members.set(name, [])
      members.get(name)!.push(user)
    }
  }
  const listed = moved.flatMap(({ channel, change }) => {
    const users = channel.listed && change.after![channel.listed.field]
    return Array.isArray(users) ? users.filter((user) => user !== null).map(String) : []
  })
  return { members, joined: await organizationsOf(db, store, [...new Set([...listed, ...[...members.values()].flat()])]) }
}
