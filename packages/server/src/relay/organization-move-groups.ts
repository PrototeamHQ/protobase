import { channelName } from './change-commands'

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
 * (`reached`), and each who left one leaves the channels `departed` reads for them. Sets and lists grow in place, so the
 * work is linear in pairs times channels.
 */
export const moveGroups = (reached: readonly ChannelRow[], joined: readonly Pair[], departed: readonly DepartedRow[]): MoveGroups => {
  const channels = new Map<string, string[]>()
  for (const row of reached) grow(channels, row.organization, () => []).push(channelName(row.resource, row.channel))
  const groups: MoveGroups = { add: new Map(), remove: new Map() }
  for (const { organization, user } of joined) for (const channel of channels.get(organization) ?? []) grow(groups.add, channel, () => new Set()).add(user)
  for (const { resource, channel, user } of departed) grow(groups.remove, channelName(resource, channel), () => new Set()).add(user)
  return groups
}
