import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { anonymousSession } from '../anonymous'
import { channelRecord } from '../channels/channel-name'
import { recordReadable } from '../channels/record-readable'
import type { Deps } from '../deps'
import { jsonBody, jsonOnly } from '../notifications/history-request'
import { badRequest, forbidden, HttpProblem, notFound } from '../problem'
import type { AdminEnv, Session } from '../types'
import type { AppRelayAudience } from './app-audience'
import { memberships } from './members-sql'
import { organizationMemberships } from './organization-audience'
import type { OrganizationMembers } from './organization-members'
import { peopleChannel } from './people-channel'
import type { RelayJobs } from './relay-jobs'
import { hasMembers, type RelayModels } from './relay-models'
import type { RealtimeRelaySettings } from './relay-options'
import { joinKey } from './join-key'
import { signTicket, type TicketSubject } from './ticket'
import { accessTokenSession, outsideClient } from '../auth/token-session'

/** Where the ticket endpoint is mounted under the system path. */
export const relayTicketPath = (systemPath: string) => `${systemPath}/relay/ticket`

/** The most channels one ticket lists, as the relay takes by default. */
export const maxTicketChannels = 200

const maxBodyBytes = 16 * 1024

const noStore = { 'Cache-Control': 'no-store' }

const requestedChannels = (body: unknown) => {
  if (body === undefined) return []
  const channels = (body as { channels?: unknown })?.channels
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw badRequest('invalid-body', 'The body is { channels?: string[] }')
  if (channels === undefined) return []
  if (!Array.isArray(channels) || !channels.every((name) => typeof name === 'string')) throw badRequest('invalid-channels', 'channels is a list of channel names, <resource>/<key>')
  if (channels.length > maxTicketChannels) throw badRequest('too-many-channels', `A ticket lists at most ${maxTicketChannels} channels`)
  return [...new Set(channels as string[])]
}

type TicketRouteInput = {
  deps: Deps
  options: RealtimeRelaySettings
  models: RelayModels
  /** The auth store's member table, when a channel's records reach their whole organization. */
  organizations: OrganizationMembers | undefined
  audience?: AppRelayAudience
  jobs: RelayJobs
  sessionEnd: (session: string) => Promise<Date | undefined>
}

/**
 * `POST /` with `{ channels?: [...] }`: a connect ticket for the relay, `{ ticket, url, channels, expiresAt }`, with the
 * relay's socket as pages reach it (`socketUrl`, a path on the app's address by default) and the
 * channels it lists, the same list as its claims. A signed-in person's ticket names their sign-in session, so a device
 * that connects adds no session, and lists every channel they are a member of, as the members resources have it, and
 * `people`, which every signed-in person has and their contacts' presence is published on; a visitor's names an
 * anonymous session of its own and only receives. A channel whose record reaches its whole organization counts as one
 * they are a member of in each organization they are a member of, as does that organization's `people/<organization>`,
 * which its members' presence is published on. Both list the open channels asked for whose records are public, read
 * by the anonymous role, as a read of the record decides it; one there is none of, one that is not public and one of a
 * resource with members are refused alike with `404`. A signed-in person's ticket queues the close of their session's
 * sockets at its expiry, once for each session. A personal access token's ticket is live only (`liveOnly`): it names
 * the person and the token, whose revocation closes the socket, lists no channel, and refuses any asked for with `403`.
 */
export const ticketRoutes = ({ deps, options, models, organizations, audience, jobs, sessionEnd }: TicketRouteInput) => {
  const app = new Hono<AdminEnv>()

  // An open channel of a public record, one a visitor may read, so no one's own access to it can end while their
  // socket stays open; anything else answers as for no record at all.
  const openChannel = async (name: string) => {
    const slash = name.indexOf('/')
    const resource = slash < 0 ? '' : name.slice(0, slash)
    const refuse = () => notFound(`There is no channel ${name}`)
    const channel = models.channels.get(resource)
    if (!channel || hasMembers(channel)) throw refuse()
    const record = channelRecord(deps.registry, resource, name.slice(slash + 1))
    if (record === undefined || record === 'too-long' || record.name !== name) throw refuse()
    if (!(await recordReadable(deps, anonymousSession(), record))) throw refuse()
    return name
  }

  const subjectOf = async (session: Session): Promise<TicketSubject> => {
    if (session.anonymous) return { anonymous: true, session: `anonymous:${crypto.randomUUID()}` }
    const refused = () => forbidden('sign-in-session-required', 'A ticket is for someone signed in with a session of the app, a personal access token, or a visitor')
    if (outsideClient(session)) throw refused()
    // Admitted with the token a moment ago; its revocation closes the socket, and its live tokens end at its expiry.
    if (session.accessToken) return { user: String(session.user.id), session: accessTokenSession(session.accessToken.id), liveOnly: true }
    const id = session.signIn?.session
    if (typeof id !== 'string' || id === '') throw refused()
    const end = await sessionEnd(id)
    if (!end || end.getTime() <= Date.now()) throw new HttpProblem(401, 'session-ended', 'Unauthorized', 'The sign-in session has ended')
    await jobs.watchSession(deps.db, id, end)
    return { user: String(session.user.id), session: id }
  }

  app.post('/', jsonOnly, bodyLimit({ maxSize: maxBodyBytes, onError: () => { throw new HttpProblem(413, 'too-large', 'Payload Too Large', `The body is larger than ${maxBodyBytes} bytes`) } }), async (c) => {
    const session = c.get('session')
    const asked = requestedChannels(await jsonBody(c))
    if (session.accessToken && asked.length > 0) throw forbidden('live-only', "A personal access token's ticket follows live queries only, and lists no channels")
    // One read at a time, so a long list holds one connection of the pool.
    const open: string[] = []
    for (const name of asked) open.push(await openChannel(name))
    const subject = await subjectOf(session)
    // A ticket issued using pre-change memberships must expire before the ordered people recheck runs.
    const readingAt = audience ? new Date() : undefined
    const people = audience && await audience.available() ? audience : undefined
    const member = []
    if ('user' in subject && !subject.liveOnly) {
      member.push(peopleChannel)
      if (!people || await people.has(subject.user)) {
        const listed = await memberships(deps.db, models, subject.user, organizations)
        const allowed = people ? await people.scopedChannels(deps.db, listed) : listed
        const shared = people ? await people.channels() : await organizationMemberships(deps.db, models, organizations, subject.user)
        member.push(...allowed, ...shared)
      }
    }
    const channels = [...new Set([...member, ...open])]
    if (channels.length > maxTicketChannels) throw new HttpProblem(422, 'too-many-channels', 'Unprocessable Content', `The ticket would list ${channels.length} channels, over the ${maxTicketChannels} the relay takes`)
    const { ticket, expiresAt } = await signTicket(options, subject, channels, readingAt)
    // A visitor's ticket names an anonymous session of its own, which its join key proves to the join of a supabase-js topic.
    const visitor = 'anonymous' in subject && { joinKey: joinKey(options.ticketKey, subject.session) }
    return c.json({ ticket, url: options.socketUrl, channels, expiresAt: expiresAt.toISOString(), ...visitor }, 200, noStore)
  })

  return app
}
