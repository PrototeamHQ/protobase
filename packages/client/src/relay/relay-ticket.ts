import { isApiError } from '../problem'
import type { Transport } from '../transport'
import type { RelayTicket } from './relay-socket'

/**
 * The relay's socket a ticket names, as a WebSocket URL: a path, such as the default `/api/realtime/socket`, is on the
 * API's own address, `baseUrl`, the page's for a relative one.
 */
export const relaySocketAddress = (url: string, baseUrl = '/api/v1') => {
  const resolved = URL.canParse(url) ? new URL(url) : new URL(url, new URL(baseUrl, globalThis.location?.href))
  if (resolved.protocol === 'https:') resolved.protocol = 'wss:'
  if (resolved.protocol === 'http:') resolved.protocol = 'ws:'
  return resolved.toString()
}

/** A ticket from the app's `POST /api/relay/ticket`, for one connection to the relay, with its socket's full address. */
export const fetchTicket = async (send: Transport, baseUrl?: string): Promise<RelayTicket> => {
  const ticket = (await (await send({ method: 'POST', path: '/relay/ticket', body: {}, system: true, cache: 'no-store' })).json()) as RelayTicket
  return { ...ticket, url: relaySocketAddress(ticket.url, baseUrl) }
}

/**
 * Whether the app refused a ticket for good, as a client error: no relay configured, no session of the app, or one that
 * ended. A network error or a server error is tried again.
 */
export const ticketRefused = (error: unknown) => isApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429
