import type { Db } from '@protobase/query'
import type { PeopleEvent } from '@protobase/schema/internal'
import type { Caller } from '../api-keys/resolve-caller'
import type { AdminAuth } from '../better-auth/create-auth'
import { dispatchJobName } from '../changes/capture-sql'
import type { ResourceChange } from '../changes/resource-change'
import { anonymousSession } from '../anonymous'
import { readableKeys } from '../channels/records-readable'
import type { Deps } from '../deps'
import { runningJobs } from '../jobs/current'
import { channelAccess } from '../realtime/channel-access'
import { callsCommands } from './calls-commands'
import { audienceChannels, changeCommands, openChannels } from './change-commands'
import { channelMembers, coMembers } from './members-sql'
import { mergedAudience, organizationAudience, organizationCoMembers } from './organization-audience'
import { organizationMembersOf } from './organization-members'
import { organizationMoves, type MemberPair } from './organization-moves'
import { peopleCommands } from './people-commands'
import type { PresenceModel } from './presence-model'
import { presenceCommands, presencePeople } from './presence-commands'
import { presenceRoutes } from './presence-route'
import { presenceWriter } from './presence-sql'
import { relayClient } from './relay-commands'
import { relayBroadcasts } from './supabase-broadcasts'
import { supabaseJoinRoutes } from './supabase-join-route'
import { relayJobs } from './relay-jobs'
import { hasMembers, relayModels } from './relay-models'
import { publicChannels } from './public-channels'
import type { RealtimeRelaySettings } from './relay-options'
import { sessionEnd } from './session-end'
import { ticketRoutes } from './ticket-route'

/**
 * The app's side of the relay: its jobs, the dispatch's hook that hands the relay each batch of changes, the ticket
 * endpoint and, with presence, the endpoint of the relay's presence reports. Needs the app's
 * own sign-in, whose sessions the tickets name.
 */
export const relayRuntime = (options: RealtimeRelaySettings, auth: AdminAuth | undefined, deps: Deps) => {
  if (!auth) throw new Error("relay needs the app's own sign-in (auth), whose sessions its tickets name and end")
  const models = relayModels(options, deps.registry.entries.map((entry) => entry.model))
  // The auth store's member table, when a channel's records reach their whole organization.
  const organizations = organizationMembersOf(models, auth.names)
  const ends = sessionEnd(auth)
  const moves = async (db: Db, pairs: readonly MemberPair[], id: string) => (organizations ? organizationMoves(db, models, organizations, pairs, id) : [])
  const commands = relayClient(options)
  const jobs = relayJobs({ client: commands, sessionEnd: ends, report: (error) => deps.report(error), moves })

  // The batch's commands, each change's audience read once in the dispatch's transaction: the members tables and the
  // organizations' members, and which open channels' records the anonymous role reads as they stand now, after every
  // change of the batch.
  const onChanges = async (trx: Db, changes: readonly ResourceChange[]) => {
    const channels = audienceChannels(models, changes)
    const wide = await organizationAudience(trx, models, organizations, changes, channels)
    const members = mergedAudience(await channelMembers(trx, models, channels), wide.channels)
    const open = await publicChannels(deps.registry, (entry, keys) => readableKeys(deps, trx, anonymousSession(), entry, keys), openChannels(models, changes))
    const people = presencePeople(models, changes)
    const present = mergedAudience(await coMembers(trx, models, people), await organizationCoMembers(trx, models, organizations, people))
    await jobs.queue(trx, [...changeCommands(models, changes, members, open, wide.organizations), ...presenceCommands(models, changes, present)])
  }

  // A report's records are written, then this process's dispatcher raises their events at once rather than at its next poll.
  const presenceApp = (key: string, presence: PresenceModel) => {
    const write = presenceWriter(deps.db, presence)
    return presenceRoutes({
      key,
      record: async (report) => {
        await write(report)
        runningJobs()?.wake(dispatchJobName)
      },
    })
  }

  // The resources whose changes the relay notices, which pages then hear of from it.
  const noticed = [...models.placements.keys()].sort()

  // The resources whose records' calls the relay carries: the channel resources with members, as `callsCommands` publishes on no other.
  const callResources = [...models.channels].filter(([, channel]) => hasMembers(channel)).map(([name]) => name).sort()

  // What `/meta` names for pages: the noticed resources, those whose calls the relay carries, and where presence is read,
  // never the reports' key.
  const meta = { resources: noticed, calls: callResources, ...(models.presence && { presence: { resource: models.presence.model.name, user: models.presence.user, status: models.presence.status, at: models.presence.at } }) }

  // Tells these people's pages on `people` that their access or rings changed, through the relay's ordered sends.
  const tellPeople = (db: Db, userIds: readonly string[], event: PeopleEvent) => jobs.queue(db, peopleCommands(crypto.randomUUID(), userIds, event))

  // Tells the pages on a record's channel its calls changed, through the relay's ordered sends, for a record of `resources`.
  const announceCalls = { resources: new Set(callResources), announce: (db: Db, record: { resource: string; key: string }) => jobs.queue(db, callsCommands(models, crypto.randomUUID(), record)) }

  // The join of a supabase-js topic's channel, for the callers that `caller` resolves from their key and access token.
  const supabaseJoin = (caller: (request: Request) => Promise<Caller>) =>
    supabaseJoinRoutes({ caller, access: channelAccess({ db: deps.db, statementTimeoutMs: deps.statementTimeoutMs }), sessions: commands.sessions, ticketKey: options.ticketKey, report: (error) => deps.report(error) })

  // The broadcast API's broadcasts, on to the relay's channels of their supabase-js topics.
  const supabaseBroadcasts = relayBroadcasts(commands.send, (error) => deps.report(error))

  return { jobs: jobs.jobs, onChanges, meta, tellPeople, announceCalls, supabaseJoin, supabaseBroadcasts, routes: () => ticketRoutes({ deps, options, models, organizations, jobs, sessionEnd: ends }), ...(options.presence && models.presence && { presenceRoutes: presenceApp(options.presence.key, models.presence) }) }
}
