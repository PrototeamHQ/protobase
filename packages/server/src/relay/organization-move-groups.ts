import { channelName } from './change-commands'
import { organizationPeopleChannel } from './people-channel'

type ChannelRow = { resource: string; channel: string; organization: string }
type Pair = { organization: string; user: string }

/** By kind, then channel, the people who join or leave it. */
export type MoveGroups = { add: Map<string, Set<string>>; remove: Map<string, Set<string>> }

const grow = <T>(map: Map<string, T>, key: string, empty: () => T) => {
  const found = map.get(key)
  if (found !== undefined) return found
  const made = empty()
  map.set(key, made)
  return made
}

/**
 * Groups each changed pair under its organization's channels, led by its `people/<organization>` channel while it has
 * any: a person who is a member now (`current`) joins them, someone who is not leaves them, and its people channel even
 * when it has none now, as one may have been joined while it had. Sets and lists grow in place, so the work is linear in pairs times channels.
 */
export const moveGroups = (current: ReadonlyMap<string, readonly string[]>, rows: readonly ChannelRow[], pairs: readonly Pair[]): MoveGroups => {
  const channels = new Map<string, string[]>()
  for (const row of rows) grow(channels, row.organization, () => [organizationPeopleChannel(row.organization)]).push(channelName(row.resource, row.channel))
  const groups: MoveGroups = { add: new Map(), remove: new Map() }
  for (const { organization, user } of pairs) {
    const kind = current.get(user)?.includes(organization) ? 'add' : 'remove'
    const leaving = kind === 'remove' ? [organizationPeopleChannel(organization)] : []
    for (const channel of channels.get(organization) ?? leaving) grow(groups[kind], channel, () => new Set()).add(user)
  }
  return groups
}
