import { isApiError } from '../problem'
import type { Transport } from '../transport'
import type { RelayTicket } from './relay-socket'

/** A socket path this client cannot place, which no later ticket changes. */
export class RelayAddressError extends Error {}

/**
 * The relay's socket a ticket names, as a WebSocket URL: a path, such as the default `/api/realtime/socket`, is on
 * `socketOrigin` when given, and otherwise on the API's own address, `baseUrl`, the page's for a relative one.
 */
export const relaySocketAddress = (url: string, baseUrl = '/api/v1', socketOrigin?: string) => {
  const page = globalThis.location?.href
  if (!URL.canParse(url) && !socketOrigin && !URL.canParse(baseUrl, page)) throw new RelayAddressError(`The relay's socket is at the path ${url}, which this client cannot place without a page: set createClient's baseUrl to the API's full address`)
  const resolved = URL.canParse(url) ? new URL(url) : new URL(url, socketOrigin ?? new URL(baseUrl, page))
  if (resolved.protocol === 'https:') resolved.protocol = 'wss:'
  if (resolved.protocol === 'http:') resolved.protocol = 'ws:'
  return resolved.toString()
}

/** A ticket from the app's `POST /api/relay/ticket`, for one connection to the relay, with its socket's full address. */
export const fetchTicket = async (send: Transport, baseUrl?: string, socketOrigin?: string): Promise<RelayTicket> => {
  const ticket = (await (await send({ method: 'POST', path: '/relay/ticket', body: {}, system: true, cache: 'no-store' })).json()) as RelayTicket
  return { ...ticket, url: relaySocketAddress(ticket.url, baseUrl, socketOrigin) }
}

/**
 * Whether the app refused a ticket for good, as a client error: no relay configured, no session of the app, or one that
 * ended, or named a socket this client cannot place. A network error or a server error is tried again.
 */
export const ticketRefused = (error: unknown) => error instanceof RelayAddressError || (isApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429)
