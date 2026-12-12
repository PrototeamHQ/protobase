import type { SocketLike } from '../channel-connection'
import { relayClient } from '../relay/relay-client'
import { fetchTicket, ticketRefused } from '../relay/relay-ticket'
import type { RelayTicket } from '../relay/relay-socket'
import { sseSocket } from '../relay/sse-socket'
import { createTransport } from '../transport'
import { realtimeClient } from './realtime-client'
import { supabaseRealtimeApi } from './supabase-realtime-api'
import { supabaseRest, type LiveUnavailable } from './supabase-rest'

export type RealtimeOptions = {
  /** The app's supabase-js URL, `<origin>/api/sb`, as supabase-js's `createClient` takes it. */
  url: string
  /** The app's publishable key. */
  key: string
  /** The signed-in person's access token, such as supabase-js's session's, or null while nobody is. */
  accessToken?: () => Promise<string | null | undefined>
  /** How long `subscribe` waits for the channel to join before it reports `TIMED_OUT`: 10 seconds, as realtime-js. */
  timeout?: number
  /** How often a table that gives no live token is read again, in milliseconds: 30 seconds by default. */
  pollInterval?: number
  fetch?: typeof fetch
  /** Opens the relay's WebSocket; the global `WebSocket` by default. */
  webSocket?: (url: string, protocols: string[]) => SocketLike
}

// The sign-in session an access token names, which a ticket of it is of; undefined for a visitor.
const sessionOf = (token: string | undefined) => {
  const payload = token?.split('.')[1]
  if (!payload) return token
  const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { session_id?: unknown }
  return typeof claims.session_id === 'string' ? claims.session_id : token
}

// Says in the console, once per table and reason, that a table is read again in place of live changes, and why.
const warnOnce = () => {
  const said = new Set<string>()
  return (unavailable: LiveUnavailable) => {
    const id = `${unavailable.table}\n${unavailable.reason}`
    if (said.has(id)) return
    said.add(id)
    console.warn(`${unavailable.table} is read again regularly instead of changing live: ${unavailable.reason}. ${unavailable.hint}`)
  }
}

/**
 * Channels as supabase-js makes them, `channel(topic).on('postgres_changes' | 'broadcast' | 'presence', ...).subscribe()`, over the app's relay,
 * with the app's supabase-js URL, its publishable key and the signed-in person's access token, as supabase-js takes
 * them. The channels share one relay socket of their own, connected with a ticket of the same key and token.
 */
export const createRealtimeClient = ({ url, key, accessToken, timeout = 10_000, pollInterval, fetch: fetcher, webSocket }: RealtimeOptions) => {
  const origin = /^(.*)\/api\/sb\/?$/.exec(url)?.[1]
  if (origin === undefined) throw new Error(`createRealtimeClient takes the app's supabase-js URL, which ends in /api/sb, not ${url}`)
  const token = async () => (await accessToken?.()) ?? undefined
  const baseUrl = `${origin}/api/v1`
  const send = createTransport({ baseUrl, headers: () => ({ apikey: key }), token, ...(fetcher && { fetch: fetcher }) })
  const openSocket = webSocket ?? ((address: string, protocols: string[]) => new WebSocket(address, protocols) as unknown as SocketLike)
  // The sign-in session each ticket was asked for with, read once the socket took the ticket: one that went stale says nothing.
  const sessions = new WeakMap<RelayTicket, string | undefined>()
  const relay = relayClient({
    ticket: async () => {
      const session = sessionOf(await token())
      const ticket = await fetchTicket(send, baseUrl)
      sessions.set(ticket, session)
      return ticket
    },
    socket: (address) => openSocket(address, []),
    events: (address) => sseSocket(address, fetcher ?? ((input, init) => fetch(input, init))),
    retryDelay: (attempt) => Math.min(30_000, 1000 * 2 ** attempt),
    final: ticketRefused,
  })
  return realtimeClient({
    relay,
    rest: supabaseRest({ url, key, accessToken: token, ...(fetcher && { fetch: fetcher }) }),
    api: supabaseRealtimeApi({ url, key, accessToken: token, ...(fetcher && { fetch: fetcher }) }),
    // A visitor's ticket proves its anonymous session with `joinKey`, which each topic's join sends.
    joinKey: () => relay.ticket()?.joinKey,
    ticketOutdated: async () => {
      const ticket = relay.ticket()
      return ticket === undefined || sessionOf(await token()) !== sessions.get(ticket)
    },
    warn: warnOnce(),
    now: () => new Date(),
    timeoutMs: timeout,
    ...(pollInterval !== undefined && { pollMs: pollInterval }),
  })
}
