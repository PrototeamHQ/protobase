import type { Session } from '../../types'
import type { LiveSubject } from './live-token'
import { accessTokenSession, outsideClient } from '../../auth/token-session'

/** How long a token lasts at most: a visitor's always, longer than the API lets anyone cache a response (it lets none). */
export const liveTokenSeconds = 3600

/**
 * Whom a live token is for: a visitor, unbound, for `liveTokenSeconds`; a person signed in with a session of the app,
 * bound to it until it ends, at most `liveTokenSeconds`; a personal access token, bound to it until it expires, at most
 * `liveTokenSeconds`. Undefined for any other caller, such as an outside app, and for a session that has ended: they
 * get no token.
 */
export const liveSubject = async (session: Session, sessionEnd: (id: string) => Promise<Date | undefined>, now = new Date()): Promise<LiveSubject | undefined> => {
  const longest = new Date(now.getTime() + liveTokenSeconds * 1000)
  if (session.anonymous) return { anonymous: true, expiresAt: longest }
  if (outsideClient(session)) return
  const token = session.accessToken
  // The request was admitted with the token a moment ago, so it stands until its expiry.
  if (token) return { user: String(session.user.id), session: accessTokenSession(token.id), expiresAt: token.expiresAt * 1000 < longest.getTime() ? new Date(token.expiresAt * 1000) : longest }
  const id = session.signIn?.session
  if (typeof id !== 'string' || id === '') return
  return sessionSubject(String(session.user.id), id, sessionEnd, now)
}

/** Whom a token is for, of a person's sign-in session: bound to it until it ends, at most `liveTokenSeconds`; undefined once it has ended. */
export const sessionSubject = async (user: string, session: string, sessionEnd: (id: string) => Promise<Date | undefined>, now = new Date()): Promise<LiveSubject | undefined> => {
  const end = await sessionEnd(session)
  if (!end || end.getTime() <= now.getTime()) return
  const longest = new Date(now.getTime() + liveTokenSeconds * 1000)
  return { user, session, expiresAt: end < longest ? end : longest }
}
