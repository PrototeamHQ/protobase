import { HttpProblem } from './problem'
import type { Session } from './types'

/** How many minutes old a strong sign-in may be where a field, a reveal or a function names none. */
export const strongSignInDefaultMinutes = 15

/** The refusal of what needs a strong sign-in more recent than the caller's, which the app answers by asking them to confirm it's them. */
export const strongSignInRequired = (minutes: number) =>
  new HttpProblem(403, 'strong-sign-in-required', 'Forbidden', `Confirm it's you with a passkey, a second step or an emailed code: this needs one in the last ${minutes} minutes.`, { minutes })

/**
 * Refuses a caller whose sign-in did not prove a passkey or a second step in the last `minutes`. Only the user's own
 * sign-in counts: staff signed in as them, and an outside app acting as them, proved nothing as them.
 */
export const requireStrongSignIn = async (session: Session, minutes: number, now = new Date()) => {
  const at = session.signIn && !session.signIn.staff && !session.client ? await session.signIn.strongAt?.() : undefined
  if (at && now.getTime() - at.getTime() <= minutes * 60_000) return
  throw strongSignInRequired(minutes)
}
