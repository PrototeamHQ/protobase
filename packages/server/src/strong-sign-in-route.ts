import { Hono } from 'hono'
import type { AdminEnv, Session } from './types'

// When the caller's own sign-in last proved a passkey or a second step: what a page's `StepUp` reads to know whether to
// ask first. Only the user's own sign-in counts, as for `requireStrongSignIn`: staff signed in as them, an outside app
// acting as them and a visitor proved nothing as them.

const strongAt = async (session: Session) => (session.anonymous || !session.signIn || session.signIn.staff || session.client ? undefined : await session.signIn.strongAt?.())

/**
 * `GET /`: `{ at, age }`, the ISO time of the caller's last strong sign-in and how many milliseconds ago that was by the
 * server's clock, so a browser whose clock is off counts from when the answer came; `{ at: null }` without one. No
 * cache may keep it.
 */
export const strongSignInRoutes = (now: () => number = Date.now) => {
  const app = new Hono<AdminEnv>()
  app.get('/', async (c) => {
    const at = await strongAt(c.get('session'))
    const body = at ? { at: at.toISOString(), age: Math.max(0, now() - at.getTime()) } : { at: null }
    return c.json(body, 200, { 'Cache-Control': 'no-store' })
  })
  return app
}
