import type { ResourceModel } from '@protobase/schema'
import type { ResourceChange } from '../changes/resource-change'
import type { Row } from '../types'
import type { MembersCommand, PublishCommand, RelayCommand } from './relay-commands'
import { hasMembers, type ListedModel, type MembersModel, type RelayModels } from './relay-models'
import { organizationPeopleChannel, peopleChannel } from './people-channel'

/** The event every notice of a change is published as. */
export const changeEvent = 'change'

/** The event that tells a person on `people` of a channel they were added to, so their open pages join it. */
export const joinedEvent = 'joined'

/** A channel by name: `<resource>/<key>`, as the record channels name it too. */
export const channelName = (resource: string, key: unknown) => `${resource}/${String(key)}`

const present = (value: unknown) => value !== null && value !== undefined

// The channels a record sits on in one state of it: one for each placing field with a value.
const channelsOf = (models: RelayModels, resource: string, record: Row | undefined) =>
  (models.placements.get(resource) ?? []).flatMap(({ field, channel }) => (record && present(record[field]) ? [channelName(channel, record[field])] : []))

/** The channels a change is noticed on: where the record was and where it is, each once. */
export const noticedChannels = (models: RelayModels, change: ResourceChange) => [...new Set([...channelsOf(models, change.resource, change.before), ...channelsOf(models, change.resource, change.after)])]

/** The open channels, without members, that a batch's notices go to everyone joined to, whose records `publicChannels` reads. */
export const openChannels = (models: RelayModels, changes: readonly ResourceChange[]) =>
  [...new Set(changes.flatMap((change) => noticedChannels(models, change)))].filter((channel) => !hasMembers(models.channels.get(channel.slice(0, channel.indexOf('/')))))

type Membership = { channel: string; user: string }
type Members = { channel: string } & MembersModel

// A members record's person in a channel, as one state of it has it; a soft-deleted record puts nobody in one.
const membership = (members: Members, record: Row | undefined): Membership | undefined => {
  if (!record || !present(record[members.field]) || !present(record[members.user])) return
  if (members.model.softDelete !== undefined && present(record[members.model.softDelete])) return
  return { channel: channelName(members.channel, record[members.field]), user: String(record[members.user]) }
}

const sameMembership = (a?: Membership, b?: Membership) => a?.channel === b?.channel && a?.user === b?.user

// For each channel resource the members resource fills: a soft delete takes the person out, an undelete puts them back.
const membersCommands = (models: RelayModels, change: ResourceChange) =>
  (models.members.get(change.resource) ?? []).flatMap((members) => {
    const before = change.operation === 'create' || change.operation === 'undelete' ? undefined : membership(members, change.before)
    const after = change.operation === 'delete' ? undefined : membership(members, change.after)
    if (sameMembership(before, after)) return []
    return [
      ...(after ? [{ kind: 'add', channel: after.channel, users: [after.user] } satisfies MembersCommand] : []),
      ...(before ? [{ kind: 'remove', channel: before.channel, users: [before.user] } satisfies MembersCommand] : []),
    ]
  })

/** By organization, its members' user ids, as `membersOf` reads them. */
export type OrganizationMembership = Map<string, string[]>

// Whether one state of a channel record reaches its whole organization: its members field is null, it is not soft-deleted.
export const reachesOrganization = (listed: ListedModel, record: Row) =>
  (listed.tenant !== undefined || listed.audience) && !present(record[listed.field]) && !(listed.model.softDelete !== undefined && present(record[listed.model.softDelete]))

// A title edit still publishes the notice, without fetching or expanding the entire audience twice.
const stillShared = (listed: ListedModel, { operation, before, after }: ResourceChange) => {
  const key = listed.model.primaryKey[0]!
  return operation === 'update' && before && after && listed.tenant !== undefined &&
    before[key] === after[key] && before[listed.tenant] === after[listed.tenant] &&
    reachesOrganization(listed, before) && reachesOrganization(listed, after)
}

/** Whether a channel record moved to another organization, which its explicit members may not be in. */
export const changesOrganization = (model: ResourceModel | undefined, { operation, before, after }: ResourceChange) =>
  model?.tenant !== undefined && operation === 'update' && before !== undefined && after !== undefined && before[model.tenant] !== after[model.tenant]

/**
 * Who a batch's moved channels name and may reach: the organizations of each person they name (`joined`), and by
 * channel the people its members resource puts in it (`members`), as `organizationTransfers` reads them.
 */
export type Transfers = { joined: OrganizationMembership; members: ReadonlyMap<string, readonly string[]> }

const isIn = ({ joined }: Transfers, user: string, organization: unknown) => present(organization) && Boolean(joined.get(user)?.includes(String(organization)))

// A channel with a members resource that moved to another organization: its people who are in that one join it, and
// the others leave before its notice.
const transferredMembers = (models: RelayModels, change: ResourceChange, transfers: Transfers) => {
  const model = models.channels.get(change.resource)?.model
  if (!changesOrganization(model, change)) return { moved: [], gone: [] }
  const channel = channelName(change.resource, change.after![model!.primaryKey[0]!])
  const people = transfers.members.get(channel) ?? []
  const stays = (user: string) => isIn(transfers, user, change.after![model!.tenant!])
  return { moved: members('add', channel, people.filter(stays)), gone: members('remove', channel, people.filter((user) => !stays(user))) }
}

/** The organizations whose members a batch's channel records reach, before or after their change, which `membersOf` reads. */
export const organizationsNoticed = (models: RelayModels, changes: readonly ResourceChange[]) => {
  const found = changes.flatMap((change) => {
    const listed = models.channels.get(change.resource)?.listed
    if (!listed?.tenant || stillShared(listed, change)) return []
    return [change.before, change.after].flatMap((record) => (record && reachesOrganization(listed, record) && present(record[listed.tenant!]) ? [String(record[listed.tenant!])] : []))
  })
  return [...new Set(found)]
}

// Who a channel record lists in one state of it, and on which channel: its organization's members when it reaches the
// whole organization, with those who left it (`left`) whose move may not have taken them out yet, also as `departed`;
// a soft-deleted record lists nobody.
const listedIn = (listed: ListedModel, record: Row | undefined, organizations: OrganizationMembership, left?: OrganizationMembership, app?: string) => {
  if (!record) return
  const value = record[listed.field]
  const deleted = listed.model.softDelete !== undefined && present(record[listed.model.softDelete])
  const channel = channelName(listed.model.name, record[listed.model.primaryKey[0]!])
  if (!reachesOrganization(listed, record)) return { channel, users: new Set(Array.isArray(value) && !deleted ? value.filter(present).map(String) : []), departed: new Set<string>(), organization: undefined }
  const organization = app ?? String(record[listed.tenant!])
  const members = new Set(organizations.get(organization) ?? [])
  const departed = new Set((left?.get(organization) ?? []).filter((user) => !members.has(user)))
  return { channel, users: new Set([...members, ...departed]), departed, organization }
}

const missing = (from: Set<string> | undefined, other: Set<string> | undefined) => [...(from ?? [])].filter((user) => !other?.has(user))

const members = (kind: MembersCommand['kind'], channel: string, users: string[]): MembersCommand[] => (users.length > 0 ? [{ kind, channel, users }] : [])

// For a channel record that lists its members: the people its change adds and removes, by diffing who it lists before
// and after. Those who left its organization count as listed before only for removals, as their move may have taken
// them out already: one the change lists is added again. Those who left (`gone`) go before the change's notice, as
// they may no longer hear of it; the rest after it. A record that starts reaching its whole organization, such as its
// organization's first, adds every member of it to that organization's `people/<organization>` too, first, those it
// listed already included, as its presence goes there once a channel reaches it: their open sockets then hear it
// without a new ticket. A record that moves to another organization keeps of the people it lists only those in that
// one (`transfers`), who join even if listed before: the others leave before its notice.
export const listedCommands = (models: RelayModels, change: ResourceChange, organizations: OrganizationMembership, left: OrganizationMembership, app?: string, transfers?: Transfers) => {
  const listed = models.channels.get(change.resource)?.listed
  if (!listed || stillShared(listed, change)) return { moved: [], gone: [] }
  const before = change.operation === 'create' || change.operation === 'undelete' ? undefined : listedIn(listed, change.before, organizations, left, app)
  const after = change.operation === 'delete' ? undefined : listedIn(listed, change.after, organizations, undefined, app)
  const moved = before && after && before.channel !== after.channel
  const transferred = transfers !== undefined && changesOrganization(listed.model, change)
  if (transferred && after && !reachesOrganization(listed, change.after!)) {
    after.users = new Set([...after.users].filter((user) => isIn(transfers, user, change.after![listed.model.tenant!])))
  }
  // Who a transferred record listed may never have joined it, and may no longer hear of it.
  const named = transferred && before && !reachesOrganization(listed, change.before!)
  const stayed = named ? undefined : before && new Set([...before.users].filter((user) => !before.departed.has(user)))
  const early = (user: string) => named || before!.departed.has(user)
  const added = after ? missing(after.users, moved ? undefined : stayed) : []
  const removed = before ? missing(before.users, moved ? undefined : after?.users) : []
  return {
    moved: [
      ...(after?.organization === undefined || after.organization === before?.organization ? [] : members('add', organizationPeopleChannel(after.organization), [...after.users])),
      ...members('add', after?.channel ?? '', added),
      ...members('remove', before?.channel ?? '', removed.filter((user) => !early(user)))],
    gone: members('remove', before?.channel ?? '', removed.filter(early)),
  }
}

const mentionsOf = (record: Row | undefined, field: string | undefined) => {
  if (field === undefined || !record) return
  const value = record[field]
  if (Array.isArray(value)) return value.filter(present).map(String)
  return present(value) ? [String(value)] : []
}

// One notice of the change on a channel: the same bytes to every socket joined to it. Who is joined is the channel's
// membership on the relay, which tickets and `channels/add` and `channels/remove` keep, so no notice lists its people.
const notice = (models: RelayModels, change: ResourceChange, channel: string): PublishCommand => {
  const options = models.channels.get(channel.slice(0, channel.indexOf('/')))!
  const mentions = mentionsOf(change.after ?? change.before, options.mentions)
  return {
    kind: 'publish',
    id: `${change.sequence}:${channel}`,
    channel,
    event: changeEvent,
    payload: { kind: change.operation, resource: change.resource, key: change.key, channel, ...(mentions !== undefined && { mentions }) },
  }
}

/** Tells only the people added to a channel, on `people`, which channel it is: nobody else learns who joined what. */
export const joinedCommand = (sequence: string, add: MembersCommand): PublishCommand => ({
  kind: 'publish',
  id: `${sequence}:${add.channel}:${joinedEvent}`,
  channel: peopleChannel,
  users: add.users,
  event: joinedEvent,
  payload: { channel: add.channel },
})

// A notice goes out on a channel with members, which only they joined, and on an open one only while its record is public (`open`).
const reaches = (models: RelayModels, command: PublishCommand, open: ReadonlySet<string>) =>
  hasMembers(models.channels.get(command.channel.slice(0, command.channel.indexOf('/')))) || open.has(command.channel)

/**
 * The relay's commands for a dispatched batch, in commit order: for each change, a person who joins a channel joins it
 * first and hears `joined` of it on `people`, someone who left its organization leaves it, then each channel the record
 * was or is on hears one notice, then a person who left the channel leaves. A notice reaches every socket joined to its channel: one with members only its members joined, and
 * an open one hears it only while its record is public (`open`), so sockets that joined it before hear nothing once it is not. A record that reaches its whole organization, before or after its change,
 * moves its organization's members (`organizations`) as a list moves the people it lists; one that reached it before
 * its change also takes out those who left it (`left`), whose own move may have run before the record moved and so
 * missed it. With organizations, a record that moved to another one takes out the people it names who are not in that
 * one before its notice, and adds those who are (`transfers`). A notice of a channel with no one to reach is left out.
 */
export const changeCommands = (
  models: RelayModels,
  changes: readonly ResourceChange[],
  open: ReadonlySet<string>,
  organizations: OrganizationMembership = new Map(),
  left: OrganizationMembership = new Map(),
  skipListed = false,
  transfers?: Transfers,
): RelayCommand[] =>
  changes.flatMap((change) => {
    const listedMoves = skipListed ? { moved: [], gone: [] } : listedCommands(models, change, organizations, left, undefined, transfers)
    const transferred = transfers ? transferredMembers(models, change, transfers) : { moved: [], gone: [] }
    const moved = [...membersCommands(models, change), ...listedMoves.moved, ...transferred.moved]
    const notices = noticedChannels(models, change)
      .map((channel) => notice(models, change, channel))
      .filter((command) => reaches(models, command, open))
    const adds = moved.filter((command) => command.kind === 'add')
    return [...adds.flatMap((add) => [add, joinedCommand(change.sequence, add)]), ...listedMoves.gone, ...transferred.gone, ...notices, ...moved.filter((command) => command.kind === 'remove')]
  })
