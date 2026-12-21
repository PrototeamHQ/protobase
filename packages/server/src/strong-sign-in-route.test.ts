import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { strongSignInRoutes } from './strong-sign-in-route'
import type { AdminEnv, Session } from './types'

const at = new Date('2026-08-01T09:00:00Z')
const own: Session = { user: { id: 'ann', roles: ['member'] }, signIn: { session: 's1', staff: false, strongAt: async () => at } }

const answer = async (session: Session) => {
  const app = new Hono<AdminEnv>()
  app.use('*', async (c, next) => {
    c.set('session', session)
    await next()
  })
  app.route('/', strongSignInRoutes())
  const response = await app.request('/')
  expect(response.headers.get('cache-control')).toBe('no-store')
  return response.json()
}

describe('the strong sign-in endpoint', () => {
  it("answers when the caller's own sign-in last proved a passkey or a second step", async () => {
    expect(await answer(own)).toEqual({ at: '2026-08-01T09:00:00.000Z' })
    expect(await answer({ ...own, signIn: { staff: false, strongAt: async () => undefined } })).toEqual({ at: null })
  })

  it('answers none for staff signed in as them, an outside app acting as them and a visitor', async () => {
    expect(await answer({ ...own, signIn: { ...own.signIn!, staff: true } })).toEqual({ at: null })
    expect(await answer({ ...own, client: { id: 'mcp', scopes: [] } })).toEqual({ at: null })
    expect(await answer({ user: { id: '', roles: ['anonymous'] }, anonymous: true })).toEqual({ at: null })
  })
})
