import { Hono } from 'hono'
import type { AdminEnv, Session } from './types'

// When the caller's own sign-in last proved a passkey or a second step: what a page's `StepUp` reads to know whether to
// ask first. Only the user's own sign-in counts, as for `requireStrongSignIn`: staff signed in as them, an outside app
// acting as them and a visitor proved nothing as them.

const strongAt = async (session: Session) => (session.anonymous || !session.signIn || session.signIn.staff || session.client ? undefined : await session.signIn.strongAt?.())

/** `GET /`: `{ at }`, the ISO time of the caller's last strong sign-in, or `null` without one. No cache may keep it. */
export const strongSignInRoutes = () => {
  const app = new Hono<AdminEnv>()
  app.get('/', async (c) => c.json({ at: (await strongAt(c.get('session')))?.toISOString() ?? null }, 200, { 'Cache-Control': 'no-store' }))
  return app
}
