import type { ResourceChange } from '../changes/resource-change'
import { usersInGroups } from './command-users'
import type { PublishCommand } from './relay-commands'
import type { RelayModels } from './relay-models'

/** The channel every signed-in person's ticket lists, which a person's presence is published on. */
export const peopleChannel = 'people'

/**
 * The channel of an organization's presence, which the tickets of its members list while it has a channel that reaches
 * the whole organization: a presence change is published there once, without naming its members.
 */
export const organizationPeopleChannel = (organization: string) => `${peopleChannel}/${organization}`

/** The event a person's new presence is published as; the relay keeps `presence` for its clients' own. */
export const presenceEvent = 'presence_changed'

/** By person, the people who share a channel with members with them, as `coMembers` reads them. */
export type CoMembers = Map<string, string[]>

/**
 * Who hears of each person's presence: by person, those who share a channel with members with them (`coMembers`), and
 * the organizations of theirs that a channel reaches as a whole (`organizations`).
 */
export type PresenceAudience = { coMembers: CoMembers; organizations: Map<string, string[]> }

const presenceRecords = (models: RelayModels, changes: readonly ResourceChange[]) => {
  const presence = models.presence
  if (!presence) return []
  return changes.flatMap((change) => (change.resource === presence.model.name && change.after ? [{ change, record: change.after }] : []))
}

/** The people a batch changes the presence of, whose audience the dispatch reads. */
export const presencePeople = (models: RelayModels, changes: readonly ResourceChange[]) =>
  [...new Set(presenceRecords(models, changes).map(({ record }) => String(record[models.presence!.user])))]

/**
 * For each change of a person's presence, the same bytes on each of their organizations' `people/<organization>`
 * channels, to everyone joined to it, and on `people` to the people who share a channel with members with them, in
 * lists of at most `maxCommandUsers`. A person with no audience is published to no one.
 */
export const presenceCommands = (models: RelayModels, changes: readonly ResourceChange[], audience: PresenceAudience): PublishCommand[] =>
  presenceRecords(models, changes).flatMap(({ change, record }) => {
    const { user, status, at } = models.presence!
    const person = String(record[user])
    const payload = { user: person, status: record[status], at: record[at] }
    const organizations = (audience.organizations.get(person) ?? []).map((organization): PublishCommand => {
      const channel = organizationPeopleChannel(organization)
      return { kind: 'publish', id: `${change.sequence}:${channel}`, channel, event: presenceEvent, payload }
    })
    const coMembers = usersInGroups(audience.coMembers.get(person) ?? []).map(
      (users, group): PublishCommand => ({ kind: 'publish', id: `${change.sequence}:${peopleChannel}${group === 0 ? '' : `:${group}`}`, channel: peopleChannel, users, event: presenceEvent, payload }),
    )
    return [...organizations, ...coMembers]
  })
