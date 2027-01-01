import { Hono } from 'hono'
import type { Caller } from '../api-keys/resolve-caller'
import { isDatabaseError } from '../error-handler'
import { jsonBody, jsonOnly } from '../notifications/history-request'
import { badRequest, forbidden, HttpProblem, unauthorized } from '../problem'
import type { ChannelAccess, Extension } from '../realtime/channel-access'
import { joinKeySession } from './join-key'
import { RelayRefusal, type RelayClient } from './relay-commands'
import { maxTopicBytes, supabaseChannel, supabasePresenceChannel } from './supabase-channels'

type JoinBody = { topic: string; private: boolean; joinKey?: string }

const joinBody = (body: unknown): JoinBody => {
  const { topic, private: isPrivate = false, joinKey } = (body ?? {}) as Record<string, unknown>
  if (typeof topic !== 'string' || topic === '' || new TextEncoder().encode(topic).length > maxTopicBytes) throw badRequest('invalid-topic', `topic is 1 to ${maxTopicBytes} bytes`)
  if (typeof isPrivate !== 'boolean') throw badRequest('invalid-private', 'private is true or false')
  if (joinKey !== undefined && typeof joinKey !== 'string') throw badRequest('invalid-join-key', "joinKey is the ticket answer's joinKey")
  return { topic, private: isPrivate, ...(joinKey !== undefined && { joinKey }) }
}

type SupabaseJoinInput = {
  caller: (request: Request) => Promise<Caller>
  access: ChannelAccess
  sessions: RelayClient['sessions']
  ticketKey: string
  report: (error: unknown) => void
}

/**
 * `POST /` with `{ topic, private?, joinKey? }`: adds the caller's relay socket to the channels of a supabase-js topic,
 * the sign-in session their access token names, or the visitor's anonymous session that `joinKey` proves. A public
 * topic always joins, its broadcasts and presence on one channel. A private one has its broadcasts and its presence on
 * a channel each, joined as the policies on `realtime.messages` let the caller read them, checked once now, as at a
 * channel's join, and to receive only when they may not send there; a part they may not read is taken off their socket.
 * One they may read nothing of, also for a database without `realtime.messages`, is refused with `403` and Supabase's
 * message. Answers each part's channel, `null` when not joined, and what the caller may do there, which a new access
 * token asks for again.
 */
export const supabaseJoinRoutes = ({ caller, access, sessions, ticketKey, report }: SupabaseJoinInput) => {
  const app = new Hono()

  // A policy that fails, such as one calling a function that raises, allows nothing, as at a channel's join.
  const denied = <T>(nothing: T) => (error: unknown) => {
    if (!isDatabaseError(error)) throw error
    report(error)
    return nothing
  }

  const sessionOf = async (who: Caller, joinKey: string | undefined) => {
    if (who.role === 'app') throw forbidden('sign-in-session-required', 'The secret key is the app’s own: send the publishable key, and a person’s access token when someone is signed in')
    if (who.role === 'authenticated') {
      const session = who.claims.session_id
      if (typeof session !== 'string' || session === '') throw unauthorized('The access token names no sign-in session')
      return session
    }
    const session = joinKey === undefined ? undefined : await joinKeySession(ticketKey, joinKey)
    if (!session) throw unauthorized("A visitor's join needs the joinKey of their relay ticket")
    return session
  }

  // The relay refuses what it does not take, such as receive-only members before it supports them: the join fails.
  const send = (kind: 'add' | 'remove', body: Parameters<RelayClient['sessions']>[1]) =>
    sessions(kind, body).catch((error: unknown) => {
      if (error instanceof RelayRefusal) throw new HttpProblem(503, 'relay-refused', 'Service Unavailable', 'The relay did not take the channel join')
      throw error
    })

  // Joins one part of a private topic as the caller may read and send there, or takes it off their socket.
  const part = async (channel: string, session: string, read: boolean, write: boolean) => {
    if (!read) {
      await send('remove', { channel, sessions: [session] })
      return { channel: null, read, write }
    }
    await send('add', { channel, sessions: [session], ...(!write && { send: false as const }) })
    return { channel, read, write }
  }

  app.post('/', jsonOnly, async (c) => {
    const who = await caller(c.req.raw)
    const body = joinBody(await jsonBody(c))
    const session = await sessionOf(who, body.joinKey)
    if (!body.private) {
      const channel = supabaseChannel(body.topic, false)
      await send('add', { channel, sessions: [session] })
      return c.json({ broadcast: { channel, read: true, write: true }, presence: { channel, read: true, write: true } })
    }
    const reads = await access.read(who, body.topic, ['broadcast', 'presence']).catch(denied(new Map<Extension, boolean>()))
    // What they may send is asked only of what they may read.
    const may = async (extension: Extension) => reads.get(extension) === true && (await access.write(who, body.topic, extension).catch(denied(false)))
    const broadcast = await part(supabaseChannel(body.topic, true), session, reads.get('broadcast') === true, await may('broadcast'))
    const presence = await part(supabasePresenceChannel(body.topic), session, reads.get('presence') === true, await may('presence'))
    if (!broadcast.channel && !presence.channel) throw forbidden('unauthorized', `Unauthorized: You do not have permissions to read from this Channel topic: ${body.topic}`)
    return c.json({ broadcast, presence })
  })

  return app
}
