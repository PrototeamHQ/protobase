import { Hono } from 'hono'
import type { Caller } from '../api-keys/resolve-caller'
import { isDatabaseError } from '../error-handler'
import { jsonBody, jsonOnly } from '../notifications/history-request'
import { badRequest, forbidden, HttpProblem, unauthorized } from '../problem'
import type { ChannelAccess, Extension } from '../realtime/channel-access'
import { joinKeySession } from './join-key'
import { RelayRefusal, type RelayClient } from './relay-commands'

/** The relay channel of a supabase-js topic: `sb:<topic>` for a public channel, `sb-private:<topic>` for a private one. */
export const supabaseChannel = (topic: string, isPrivate: boolean) => `${isPrivate ? 'sb-private' : 'sb'}:${topic}`

// The longest topic whose channel name, with its longer prefix, still fits the relay's 256 bytes.
const maxTopicBytes = 256 - 'sb-private:'.length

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
 * `POST /` with `{ topic, private?, joinKey? }`: adds the caller's relay socket to the channel of a supabase-js topic,
 * the sign-in session their access token names, or the visitor's anonymous session that `joinKey` proves. A public
 * topic always joins. A private one joins when the policies on `realtime.messages` let the caller read its broadcasts
 * or presence, checked once now, as at a channel's join, and to receive only when they may not send broadcasts there;
 * one they may read nothing of, also for a database without `realtime.messages`, is taken off their socket and refused
 * with `403` and Supabase's message. Answers what the caller may do there, which a new access token asks for again.
 */
export const supabaseJoinRoutes = ({ caller, access, sessions, ticketKey, report }: SupabaseJoinInput) => {
  const app = new Hono()

  // A policy that fails, such as one calling a function that raises, allows nothing, as at a channel's join.
  const denied = <T>(nothing: T) => (error: unknown) => {
    if (!isDatabaseError(error)) throw error
    report(error)
    return nothing
  }

  const sessionOf = (who: Caller, joinKey: string | undefined) => {
    if (who.role === 'app') throw forbidden('sign-in-session-required', 'The secret key is the app’s own: send the publishable key, and a person’s access token when someone is signed in')
    if (who.role === 'authenticated') {
      const session = who.claims.session_id
      if (typeof session !== 'string' || session === '') throw unauthorized('The access token names no sign-in session')
      return session
    }
    const session = joinKey === undefined ? undefined : joinKeySession(ticketKey, joinKey)
    if (!session) throw unauthorized("A visitor's join needs the joinKey of their relay ticket")
    return session
  }

  // The relay refuses what it does not take, such as receive-only members before it supports them: the join fails.
  const send = (kind: 'add' | 'remove', body: Parameters<RelayClient['sessions']>[1]) =>
    sessions(kind, body).catch((error: unknown) => {
      if (error instanceof RelayRefusal) throw new HttpProblem(503, 'relay-refused', 'Service Unavailable', 'The relay did not take the channel join')
      throw error
    })

  app.post('/', jsonOnly, async (c) => {
    const who = await caller(c.req.raw)
    const body = joinBody(await jsonBody(c))
    const session = sessionOf(who, body.joinKey)
    const channel = supabaseChannel(body.topic, body.private)
    if (!body.private) {
      await send('add', { channel, sessions: [session] })
      return c.json({ channel, broadcast: { read: true, write: true }, presence: { read: true, write: true } })
    }
    const reads = await access.read(who, body.topic, ['broadcast', 'presence']).catch(denied(new Map<Extension, boolean>()))
    if (![...reads.values()].some(Boolean)) {
      await send('remove', { channel, sessions: [session] })
      throw forbidden('unauthorized', `Unauthorized: You do not have permissions to read from this Channel topic: ${body.topic}`)
    }
    const writes = { broadcast: await access.write(who, body.topic, 'broadcast').catch(denied(false)), presence: await access.write(who, body.topic, 'presence').catch(denied(false)) }
    await send('add', { channel, sessions: [session], ...(!writes.broadcast && { send: false as const }) })
    return c.json({ channel, broadcast: { read: reads.get('broadcast') === true, write: writes.broadcast }, presence: { read: reads.get('presence') === true, write: writes.presence } })
  })

  return app
}
