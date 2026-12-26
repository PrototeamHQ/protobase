import { defineJob } from '../jobs/define-job'
import type { Db } from '@protobase/query'
import { commandBatches, droppedError } from './command-batches'
import { usersInGroups } from './command-users'
import { organizationMembersJob, relaySendGroup, relaySendJob } from './organization-members-sql'
import type { MemberPair } from './organization-moves'
import { RelayRefusal, type RelayClient, type RelayCommand } from './relay-commands'
import { closeSessionsJob } from './sessions-sql'
import type { Departure } from './departures-sql'
import type { ObservedPresence } from './app-presence'
import { relayPeopleSendJob } from './app-people-sql'
import { ticketSeconds } from './ticket'

type PeopleMove = {
  removed: readonly string[]
  channel: string
  observed: readonly ObservedPresence[]
  commands: AsyncIterable<RelayCommand[]>
}
type RelayJobsInput = {
  client: Pick<RelayClient, 'send' | 'closeSession'>
  /** When a sign-in session ends now, or `undefined` once it is gone. */
  sessionEnd: (session: string) => Promise<Date | undefined>
  /** Where a command the relay refused goes, and one dropped as over its request limit. */
  report: (error: unknown) => void
  /** The commands that move these people in or out of their organizations' organization-wide channels, as they are now. */
  moves: (db: Db, pairs: readonly MemberPair[], id: string) => Promise<RelayCommand[]>
  /** These people's departures as recorded now, read before their moves read who is in each organization. */
  departures: (db: Db, pairs: readonly MemberPair[]) => Promise<Departure[]>
  /** Marks the departures a move read settled, once the relay took every command of it. */
  settle: (db: Db, read: readonly Departure[]) => Promise<void>
  /** Reconciles the changed accounts with their app's current people audience. */
  people?: {
    moves: (db: Db, users: readonly string[], id: string) => Promise<PeopleMove | undefined>
    presence: (db: Db, move: PeopleMove, id: string) => Promise<RelayCommand[]>
  }
  /** The relay's request limit for the app: a join or leave is split within it, and a command it cannot fit is dropped where it is queued. */
  requestBytes: number
}

/** A `relay.send` job: a dispatch's commands, or the people a change of the member table moves, whose commands it reads when it runs. */
type PeoplePayload = { people: string[]; recheck?: true }
type Commands = { commands: RelayCommand[] }
type SendPayload = Commands | { members: MemberPair[] }
const peopleRecheckJob = 'relay.people-recheck'
const orderedSend = { ordered: true, maxAttempts: 1_000_000, retryDelay: '1 second', maxRetryDelay: '1 minute', timeout: '5 minutes' } as const

/**
 * The relay's jobs:
 *
 * - `relay.send`, the commands of each dispatch that has anything for the relay, in as many jobs as keep each one's
 *   commands within `sendJobBytes`, and one for each statement that changes who is in an organization, whose moves it
 *   reads as membership stands when it runs; in order, one at a time. A relay that is down holds back the later ones,
 *   which keep trying, once a minute at most; every command is idempotent, so a retry sends them all again. A command
 *   the relay refuses is reported; a notice or join is then passed over, but a removal holds back the later ones like a
 *   relay that is down, so no one who left hears them. A join or leave goes as several, each request within the relay's
 *   request limit; a notice over it, or a join or leave of someone whose request alone is, is dropped and reported
 *   where it is queued or read, since the relay would refuse it on every try. Once the relay took a move's commands,
 *   the departures it read before reading who is in each organization are settled; one recorded after that read stays
 *   for its own move.
 * - `relay.people-send`, an app audience's sends and access changes, ordered together on the same queue.
 * - `relay.close-sessions`, which the delete of sign-in sessions queues: it closes their sockets.
 * - `relay.session-expiry`, queued at a ticket for its sign-in session's expiry: it closes the session's sockets once
 *   it expired or is gone, and waits for the new expiry of one that was extended meanwhile.
 * - `relay.organization-members`, which an earlier version's trigger queued for a change of the auth store's member
 *   table: it queues the commands that move those people in or out of the organization-wide channels, after the sends
 *   queued before it.
 * - `relay.people-recheck`, which waits out tickets that may still hold the previous people access, then queues
 *   their recheck in the ordered group without holding up sends during the wait.
 */
export const relayJobs = ({ client, sessionEnd, report, moves, departures, settle, people, requestBytes }: RelayJobsInput) => {
  // The commands without those over the relay's request limit, which are reported, in jobs of bounded size.
  const bounded = (commands: readonly RelayCommand[]) => {
    const { batches, dropped } = commandBatches(commands, requestBytes)
    if (dropped.length > 0) report(droppedError(dropped, requestBytes))
    return batches
  }

  const sendCommand = (command: RelayCommand) => client.send(command).catch((error: unknown) => {
    if (!(error instanceof RelayRefusal)) throw error
    report(error)
    if (command.kind === 'remove') throw error
  })

  const send = defineJob<SendPayload>({
    ...orderedSend,
    name: relaySendJob,
    run: async (payload, { db, job }): Promise<void> => {
      const read = 'members' in payload ? await departures(db, payload.members) : []
      const commands = 'commands' in payload ? payload.commands : bounded(await moves(db, payload.members, job.id)).flat()
      const reconcile = new Set<string>()
      for (const command of commands) {
        if (peopleSend && command.kind === 'add') {
          for (const user of command.users) reconcile.add(user)
        } else {
          await sendCommand(command)
        }
      }
      if (peopleSend && reconcile.size) {
        // An add carried over from the original queue may name someone who has since lost access.
        await peopleSend.enqueueMany(db, usersInGroups([...reconcile]).map((people) => ({ payload: { people }, options: { group: relaySendGroup } })))
      }
      await settle(db, read)
    },
  })

  const peopleSend = people && defineJob<PeoplePayload | Commands>({
    ...orderedSend,
    name: relayPeopleSendJob,
    run: async (payload, { db, job }) => {
      if ('commands' in payload) {
        for (const command of payload.commands) await sendCommand(command)
        return
      }
      const move = await people.moves(db, payload.people, job.id)
      if (!move) return
      for await (const commands of move.commands) {
        for (const command of bounded(commands).flat()) await sendCommand(command)
      }
      await db.transaction().execute(async (trx) => {
        await queue(trx, await people.presence(trx, move, job.id))
        if (!payload.recheck) await peopleRecheck.enqueue(trx, { people: payload.people }, {
          key: job.id, runAt: new Date(Date.now() + (ticketSeconds + 1) * 1000),
        })
      })
    },
  })

  const peopleRecheck = defineJob<{ people: string[] }>({
    name: peopleRecheckJob,
    retryDelay: '5 seconds',
    run: async ({ people }, { db }) => {
      await peopleSend?.enqueue(db, { people, recheck: true }, { group: relaySendGroup })
    },
  })

  const closeSessions = defineJob<{ sessions: string[] }>({
    name: closeSessionsJob,
    retryDelay: '5 seconds',
    run: async ({ sessions }) => {
      for (const session of sessions) await client.closeSession(session)
    },
  })

  const sessionExpiry = defineJob<{ session: string }>({
    name: 'relay.session-expiry',
    retryDelay: '5 seconds',
    run: async ({ session }, { db }) => {
      const end = await sessionEnd(session)
      if (end && end.getTime() > Date.now()) {
        await sessionExpiry.enqueue(db, { session }, { key: session, runAt: end })
        return
      }
      await client.closeSession(session)
    },
  })

  // A dispatch's commands, in its transaction; nothing when it has none.
  const queue = async (db: Db, commands: readonly RelayCommand[]): Promise<void> => {
    await (peopleSend ?? send).enqueueMany(db, bounded(commands).map((batch) => ({ payload: { commands: batch }, options: { group: relaySendGroup } })))
  }

  const organizationMembers = defineJob<{ members: MemberPair[] }>({
    name: organizationMembersJob,
    retryDelay: '5 seconds',
    run: async ({ members }, { db, job }) => {
      await queue(db, await moves(db, members, job.id))
    },
  })

  return {
    jobs: [send, closeSessions, sessionExpiry, organizationMembers, ...(peopleSend ? [peopleSend, peopleRecheck] : [])],
    /** Queues a dispatch's commands, in its transaction; nothing when it has none. */
    queue,
    /** Queues the close of the session's sockets at its expiry, once for each session. */
    watchSession: (db: Parameters<typeof send.enqueue>[0], session: string, end: Date) => sessionExpiry.enqueue(db, { session }, { key: session, runAt: end }),
  }
}

export type RelayJobs = ReturnType<typeof relayJobs>

/**
 * The relay's jobs while the app can use the relay but does not: `relay.close-sessions`, which the delete of sign-in
 * sessions queues all the same, and `relay.send` and `relay.organization-members`, which a change of who is in an
 * organization does, complete at once, as no socket is open on the relay.
 */
export const idleRelayJobs = (people = false) => [
  defineJob<{ sessions: string[] }>({ name: closeSessionsJob, run: async () => {} }),
  defineJob<SendPayload>({ name: relaySendJob, ordered: true, run: async () => {} }),
  ...(people ? [
    defineJob<PeoplePayload | Commands>({ name: relayPeopleSendJob, ordered: true, run: async () => {} }),
    defineJob<{ people: string[] }>({ name: peopleRecheckJob, run: async () => {} }),
  ] : []),
  defineJob<{ members: MemberPair[] }>({ name: organizationMembersJob, run: async () => {} }),
]
