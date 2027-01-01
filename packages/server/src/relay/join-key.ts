import { deriveKey } from '../secrets/derive-key'
import { sameSecret } from '../secrets/same-secret'
import { signText } from '../secrets/sign-text'

const macOf = async (ticketKey: string, session: string) => signText(await deriveKey(ticketKey, 'protobase supabase join'), session)

/**
 * A visitor's join key: their ticket's anonymous session and a MAC of it with a key derived from the ticket key, which the app's join of
 * a supabase-js topic takes as proof that the session is theirs, as a visitor has no other credential that names it.
 */
export const joinKey = async (ticketKey: string, session: string) => `${session}.${await macOf(ticketKey, session)}`

/** The anonymous session a join key names, or undefined for one the ticket key did not make. */
export const joinKeySession = async (ticketKey: string, key: string) => {
  const dot = key.lastIndexOf('.')
  if (dot <= 0) return
  const session = key.slice(0, dot)
  return sameSecret(key.slice(dot + 1), await macOf(ticketKey, session)) ? session : undefined
}
