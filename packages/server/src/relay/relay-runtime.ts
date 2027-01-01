import type { Db } from '@protobase/query'
import { peopleEvents, type PeopleEvent } from '@protobase/schema/internal'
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
import { changeCommands, changeEvent, joinedEvent, openChannels, organizationsNoticed } from './change-commands'
import { departuresAt, departuresOf, pruneDepartures, settleDepartures, type Departure } from './departures-sql'
import { coMembers, currentChannelGrants } from './members-sql'
import { organizationAudience, presenceOrganizations } from './organization-audience'
import { organizationCommands } from './organization-grants'
import { organizationMembersOf } from './organization-members'
import { organizationTransfers } from './organization-transfers'
import { organizationMoves, type MemberPair } from './organization-moves'
import { peopleCommands } from './people-commands'
import type { PresenceModel } from './presence-model'
import { presenceCommands, presencePeople } from './presence-commands'
import { presenceRoutes } from './presence-route'
import { presenceWriter } from './presence-sql'
import { relayClient, type RelayCommand } from './relay-commands'
import { relayBroadcasts } from './supabase-broadcasts'
import { supabaseJoinRoutes } from './supabase-join-route'
import { relayJobs } from './relay-jobs'
import { hasMembers, relayModels } from './relay-models'
import { publicChannels } from './public-channels'
import { defaultRequestBytes, type RealtimeRelaySettings } from './relay-options'
import { appSessionEnd } from './session-end'
import { appRelayAudience } from './app-audience'
import { clearPeoplePresence, observePeoplePresence } from './app-presence'
import { ticketRoutes } from './ticket-route'

/**
 * The app's side of the relay: its jobs, the dispatch's hook that hands the relay each batch of changes, the ticket
 * endpoint and, with presence, the endpoint of the relay's presence reports. A person's ticket names their session of
 * the app's own sign-in (`auth`); without it, tickets are for visitors only. `changes` is the schema of its outbox, which
 * departures settle against.
 */
export const relayRuntime = (options: RealtimeRelaySettings, auth: AdminAuth | undefined, deps: Deps, changes: string) => {
  const people = auth?.appPeople
  const models = relayModels(options, deps.registry.entries.map((entry) => entry.model), Boolean(people))
  const audience = people && appRelayAudience(people, models, options.app, deps.db)
  // The auth store's member table, when a channel's records reach their whole organization.
  const organizations = audience ? undefined : organizationMembersOf(models, auth?.names)
  const ends = appSessionEnd(auth)
  const moves = async (db: Db, pairs: readonly MemberPair[], id: string) => (organizations ? organizationMoves(db, models, organizations, pairs, id) : [])
  const commands = relayClient(options)
  const departures = async (db: Db, pairs: readonly MemberPair[]) => (organizations ? departuresAt(db, pairs) : [])
  const settle = (db: Db, read: readonly Departure[]) => settleDepartures(db, changes, read)
  const jobs = relayJobs({
    client: commands, sessionEnd: ends, report: (error) => deps.report(error), moves, departures, settle,
    currentGrants: audience?.currentGrants ?? ((db, commands) => currentChannelGrants(db, models, organizations, commands)),
    ...(organizations && { grants: (db, commands) => organizationCommands(db, models, organizations, commands) }),
    ...(audience && { people: {
      eligible: audience.eligible,
      moves: async (db, ids, id) => {
        if (!(await audience.available(db))) return
        const observed = models.presence ? await observePeoplePresence(db, models.presence, ids) : []
        return { observed, ...await audience.reconcile(db, ids, id) }
      },
      presence: async (db, move, id) => models.presence ? clearPeoplePresence(db, models.presence, move, id) : [],
    } }),
    requestBytes: options.requestBytes ?? defaultRequestBytes,
  })

  // The batch's commands, read once in the dispatch's transaction: the members of the organizations a channel record
  // reaches, which move with it, then those who left them whose departure is still counted, and which open channels'
  // records the anonymous role reads as they stand now, after every change of the batch. Presence reads only which
  // organizations hear of it, never their members. The departures no later dispatch needs go.
  const onChanges = async (trx: Db, batch: readonly ResourceChange[]) => {
    const reached = await organizationAudience(trx, models, organizations, batch)
    const left = organizations ? await departuresOf(trx, organizationsNoticed(models, batch)) : new Map<string, string[]>()
    const open = await publicChannels(deps.registry, (entry, keys) => readableKeys(deps, trx, anonymousSession(), entry, keys), openChannels(models, batch))
    if (await audience?.available(trx) && audience) {
      const pending: RelayCommand[] = []
      const notices: RelayCommand[] = []
      const flush = async (commands: readonly RelayCommand[]) => {
        if (commands.length === 0) return
        const channels = await audience.scopedChannels(trx, commands.filter(({ kind }) => kind !== 'remove').map(({ channel }) => channel))
        const users = new Set(await audience.eligible([...new Set(commands.flatMap((command) => command.users ?? []))], trx))
        await jobs.queue(trx, commands.flatMap((command): RelayCommand[] => {
          if (command.kind !== 'remove' && !channels.has(command.channel)) return []
          if (command.kind === 'remove' || command.users === undefined) return [command]
          const eligible = command.users.filter((id) => users.has(id))
          if (command.kind === 'publish' && command.event === joinedEvent && !channels.has(String(command.payload.channel))) return []
          return eligible.length ? [{ ...command, users: eligible }] : []
        }))
      }
      for (const change of batch) {
        const moved = await audience.moveChannel(trx, change, async (db, commands) => {
          await flush(pending.splice(0))
          await jobs.queue(db, commands)
        })
        for (const command of changeCommands(models, [change], open, undefined, undefined, moved)) {
          if (command.kind === 'publish' && command.event === changeEvent) notices.push(command)
          else pending.push(command)
        }
      }
      // Apply membership changes in their original order before anyone hears this batch's record notices.
      await flush(pending)
      await flush(notices)
      await jobs.queue(trx, presenceCommands(models, batch, await audience.presence(trx, presencePeople(models, batch))))
      return
    }
    const people = presencePeople(models, batch)
    const present = { coMembers: await coMembers(trx, models, people), organizations: await presenceOrganizations(trx, models, organizations, people) }
    const transfers = organizations && await organizationTransfers(trx, models, organizations, batch)
    await jobs.queue(trx, [...changeCommands(models, batch, open, reached, left, false, transfers), ...presenceCommands(models, batch, present)])
    if (organizations) await pruneDepartures(trx, changes)
  }

  // A report's records are written, then this process's dispatcher raises their events at once rather than at its next poll.
  const presenceApp = (key: string, presence: PresenceModel) => {
    const write = presenceWriter(deps.db, presence)
    return presenceRoutes({
      key,
      record: async (report) => {
        const allowed = audience && await audience.available() && new Set(await audience.eligible(report.changes.map(({ user }) => user)))
        await write(allowed ? { ...report, changes: report.changes.filter(({ user }) => allowed.has(user)) } : report)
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
  const tellPeople = async (db: Db, userIds: readonly string[], event: PeopleEvent) =>
    jobs.queue(db, peopleCommands(crypto.randomUUID(), event === peopleEvents.rings && audience && await audience.available(db) ? await audience.eligible(userIds, db) : userIds, event))

  // Tells the pages on a record's channel its calls changed, through the relay's ordered sends, for a record of `resources`.
  const announceCalls = { resources: new Set(callResources), announce: async (db: Db, record: { resource: string; key: string }) => {
    const commands = callsCommands(models, crypto.randomUUID(), record)
    const allowed = audience && await audience.available(db) ? await audience.scopedChannels(db, commands.map(({ channel }) => channel)) : undefined
    await jobs.queue(db, allowed ? commands.filter(({ channel }) => allowed.has(channel)) : commands)
  } }

  // The join of a supabase-js topic's channel, for the callers that `caller` resolves from their key and access token.
  const supabaseJoin = (caller: (request: Request) => Promise<Caller>) =>
    supabaseJoinRoutes({ caller, access: channelAccess({ db: deps.db, statementTimeoutMs: deps.statementTimeoutMs }), sessions: commands.sessions, ticketKey: options.ticketKey, report: (error) => deps.report(error) })

  // The broadcast API's broadcasts, on to the relay's channels of their supabase-js topics.
  const supabaseBroadcasts = relayBroadcasts(commands.send)

  return { jobs: jobs.jobs, onChanges, meta, tellPeople, announceCalls, supabaseJoin, supabaseBroadcasts, routes: () => ticketRoutes({ deps, options, models, organizations, ...(audience && { audience }), jobs, sessionEnd: appSessionEnd(auth, true) }), ...(options.presence && models.presence && { presenceRoutes: presenceApp(options.presence.key, models.presence) }) }
}
