import { unauthorized } from '../problem'

// A socket ticket: what lets a page that holds no credential, such as a sandboxed frame, open one function's socket as
// the person whose page asked for it. It holds that page's own credential, its session cookie or bearer token, sealed
// with the app's secret, so its holder can neither read nor use it for anything else. The socket signs in with it as
// the page would, and the framework's check of an open socket each minute signs in with it again, so the socket closes
// once the session ends, or its person is banned or changes roles, as the store that holds them says.

const prefix = 'pbst.'

/** How long after it was made a ticket opens its socket; the socket it opened stays as long as its session does. */
export const socketTicketSeconds = 60

/** What a ticket holds: the function whose socket it opens, the credential it signs in with, and when it was made. */
type Sealed = { fn: string; cookie?: string; authorization?: string; at: number }

const keyOf = async (secret: string) => {
  const material = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`protobase socket ticket\0${secret}`))
  return crypto.subtle.importKey('raw', material, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/** A ticket for the socket of `fn`, signing in as the request whose credential it seals. */
export const sealSocketTicket = async (secret: string, fn: string, headers: Headers, now = Date.now()) => {
  const cookie = headers.get('cookie') ?? undefined
  const authorization = headers.get('authorization') ?? undefined
  const sealed: Sealed = { fn, ...(cookie && { cookie }), ...(authorization && { authorization }), at: now }
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyOf(secret), new TextEncoder().encode(JSON.stringify(sealed))))
  return `${prefix}${Buffer.concat([iv, body]).toString('base64url')}`
}

/** Whether a socket's `ticket` is one the framework made, rather than the app's own. */
export const isSocketTicket = (ticket: string | null): ticket is string => ticket !== null && ticket.startsWith(prefix)

const notOurs = () => unauthorized('This socket ticket is not one the app made')

// A ticket another key sealed, or that was changed, fails to decrypt with the operation's own error
const open = async (secret: string, ticket: string): Promise<Sealed> => {
  const raw = Buffer.from(ticket.slice(prefix.length), 'base64url')
  if (raw.length < 29) throw notOurs()
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12) }, await keyOf(secret), raw.subarray(12)).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'OperationError') throw notOurs()
    throw error
  })
  return JSON.parse(new TextDecoder().decode(plain)) as Sealed
}

/**
 * The upgrade request of `fn`'s socket as the page that asked for `ticket` would send it: its credential in place of
 * the ticket, from no other origin. `opening` refuses a ticket older than `socketTicketSeconds`, as the socket opens;
 * the checks of a socket it opened take it at any age, as the session it holds decides. A ticket of another function,
 * or one the app did not make, is a 401.
 */
export const ticketedRequest = async (secret: string, request: Request, fn: string, ticket: string, { opening, now = Date.now() }: { opening: boolean; now?: number }) => {
  const sealed = await open(secret, ticket)
  if (sealed.fn !== fn) throw unauthorized(`This socket ticket opens the socket of ${sealed.fn}, not ${fn}`)
  if (opening && now - sealed.at > socketTicketSeconds * 1000) throw unauthorized('This socket ticket is too old: ask for a new one')
  const headers = new Headers(request.headers)
  headers.delete('origin')
  headers.delete('cookie')
  headers.delete('authorization')
  if (sealed.cookie) headers.set('cookie', sealed.cookie)
  if (sealed.authorization) headers.set('authorization', sealed.authorization)
  return new Request(request, { headers })
}
