import { createHmac, timingSafeEqual } from 'node:crypto'

// What the key's MAC covers, apart from any other use of the ticket key.
const purpose = 'supabase join'

const macOf = (ticketKey: string, session: string) => createHmac('sha256', ticketKey).update(`${purpose}:${session}`).digest('base64url')

/**
 * A visitor's join key: their ticket's anonymous session and a MAC of it with the ticket key, which the app's join of
 * a supabase-js topic takes as proof that the session is theirs, as a visitor has no other credential that names it.
 */
export const joinKey = (ticketKey: string, session: string) => `${session}.${macOf(ticketKey, session)}`

/** The anonymous session a join key names, or undefined for one the ticket key did not make. */
export const joinKeySession = (ticketKey: string, key: string) => {
  const dot = key.lastIndexOf('.')
  if (dot <= 0) return
  const session = key.slice(0, dot)
  const given = Buffer.from(key.slice(dot + 1))
  const expected = Buffer.from(macOf(ticketKey, session))
  return given.length === expected.length && timingSafeEqual(given, expected) ? session : undefined
}
