import type { Db } from '@protobase/query'
import { joinedCommand } from './change-commands'
import { usersInGroups } from './command-users'
import { departedChannels, organizationChannels } from './organization-channels-sql'
import { membershipsOf } from './members-sql'
import { organizationGrants } from './organization-grants'
import { moveGroups } from './organization-move-groups'
import { organizationResources, organizationsOf, type OrganizationMembers } from './organization-members'
import type { MembersCommand, RelayCommand } from './relay-commands'
import { tenantChannels, type RelayModels } from './relay-models'

/** A person whose membership of an organization a statement changed, as the member table's trigger queues them. */
export type MemberPair = { organization: string; user: string }

const unique = (pairs: readonly MemberPair[]) => [...new Map(pairs.map((pair) => [`${pair.organization}\n${pair.user}`, pair])).values()]

/**
 * The commands that bring each person's sockets in line with whether they are a member of the organization now, read
 * once: someone who is joins every channel of its records that reach the whole organization, and its
 * `people/<organization>` channel while it has one, and hears `joined` of each on `people`; someone who is not leaves
 * its people channel, every channel of the resources that can reach the whole organization, as a record may have
 * stopped reaching it before this ran, and of the other channels those that still list them. Each command lists at most `maxCommandUsers` people, so a statement that moves many
 * makes more commands, not larger ones, and `joined` notices that stay small. `id` makes the `joined` notices' ids, so
 * a retry sends the same.
 */
export const organizationMoves = async (db: Db, models: RelayModels, store: OrganizationMembers, pairs: readonly MemberPair[], id: string): Promise<RelayCommand[]> => {
  const resources = organizationResources(models)
  if (tenantChannels(models).length === 0 || pairs.length === 0) return []
  const current = await organizationsOf(db, store, [...new Set(pairs.map((pair) => pair.user))])
  const isMember = (pair: MemberPair) => current.get(pair.user)?.includes(pair.organization) ?? false
  const joined = unique(pairs.filter(isMember))
  const left = unique(pairs.filter((pair) => !isMember(pair)))
  const reached = joined.length && resources.length ? (await organizationChannels(resources, [...new Set(joined.map((pair) => pair.organization))]).execute(db)).rows : []
  const departed = left.length && resources.length ? (await departedChannels(resources.map(([name, { model }]) => [name, model]), left).execute(db)).rows : []
  const moves = moveGroups(reached, joined, left, departed)
  // A private channel can list a person who rejoins already, and one who left still. Only their own memberships are read.
  const users = [...new Set(pairs.map(({ user }) => user))]
  const listed = await membershipsOf(db, models, users)
  const allowed = await organizationGrants(db, models, store, [...listed.keys()], users)
  const move = (kind: 'add' | 'remove', channel: string, user: string) => {
    if (!moves[kind].has(channel)) moves[kind].set(channel, new Set())
    moves[kind].get(channel)!.add(user)
  }
  for (const [channel, named] of listed) {
    for (const { user, organization } of joined) if (named.has(user) && allowed(channel, user, organization)) move('add', channel, user)
    for (const { user } of left) if (named.has(user) && !allowed(channel, user)) move('remove', channel, user)
  }
  // A channel's later groups of people take their own `joined` ids.
  const commands = (kind: 'add' | 'remove') =>
    [...moves[kind]].flatMap(([channel, users]) => usersInGroups([...users]).map((group, index) => ({ command: { kind, channel, users: group } satisfies MembersCommand, id: index === 0 ? id : `${id}:${index}` })))
  return [...commands('add').flatMap(({ command, id }) => [command, joinedCommand(id, command)]), ...commands('remove').map(({ command }) => command)]
}
