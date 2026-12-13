import { channelName } from './change-commands'
import { organizationPeopleChannel } from './people-channel'

type ChannelRow = { resource: string; channel: string; organization: string }
type DepartedRow = { resource: string; channel: string; user: string }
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
 * Groups the moves by channel: each person who joined an organization (`joined`) joins the channels that reach it
 * (`reached`), led by its `people/<organization>` channel while it has any; each who left one (`left`) leaves its
 * people channel, even when it has no such channel now, as one may have been joined while it had, and the channels
 * `departed` reads for them. Sets and lists grow in place, so the work is linear in pairs times channels.
 */
export const moveGroups = (reached: readonly ChannelRow[], joined: readonly Pair[], left: readonly Pair[], departed: readonly DepartedRow[]): MoveGroups => {
  const channels = new Map<string, string[]>()
  for (const row of reached) grow(channels, row.organization, () => [organizationPeopleChannel(row.organization)]).push(channelName(row.resource, row.channel))
  const groups: MoveGroups = { add: new Map(), remove: new Map() }
  for (const { organization, user } of joined) for (const channel of channels.get(organization) ?? []) grow(groups.add, channel, () => new Set()).add(user)
  for (const { organization, user } of left) grow(groups.remove, organizationPeopleChannel(organization), () => new Set()).add(user)
  for (const { resource, channel, user } of departed) grow(groups.remove, channelName(resource, channel), () => new Set()).add(user)
  return groups
}
