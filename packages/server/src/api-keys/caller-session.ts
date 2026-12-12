import { anonymousSession } from '../anonymous'
import { forbidden } from '../problem'
import type { Authenticator, Session } from '../types'
import type { Caller } from './resolve-caller'

/**
 * `authenticate`, but for a request with supabase-js's `apikey` header, the session its caller has: a visitor's for
 * the publishable key alone, and for a person's access token the sign-in session it names. The secret key is the
 * app's own, no one's, and is refused with `403`.
 */
export const withSupabaseCallers = (authenticate: Authenticator, caller: (request: Request) => Promise<Caller>): Authenticator => async (request) => {
  if (!request.headers.has('apikey')) return authenticate(request)
  const resolved = await caller(request)
  if (resolved.role === 'anon') return anonymousSession()
  if (resolved.role === 'app') throw forbidden('sign-in-session-required', 'The secret key is the app’s own: send the publishable key, and a person’s access token when someone is signed in')
  const session = resolved.claims.session_id
  return { user: { id: String(resolved.claims.sub), roles: [] }, ...(typeof session === 'string' && session !== '' && { signIn: { session, staff: false } }) } satisfies Session
}
