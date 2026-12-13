import { describe, expect, it } from 'vitest'
import type { LiveTokens } from '../../live/token/live-tokens'
import { callerSubject } from './rest-live-token'

const tokens = (open: boolean) => ({ sessionSubject: async (user: string, session: string) => (open ? { user, session, expiresAt: new Date(0) } : undefined) }) as unknown as LiveTokens
const person = { role: 'authenticated', claims: { sub: 'u1', session_id: 's1', role: 'authenticated' } } as const

describe('callerSubject', () => {
  it("is the person in their open sign-in session, and says a session that ended ended, which nothing follows", async () => {
    expect(await callerSubject(tokens(true), person, 'public.docs')).toEqual({ user: 'u1', session: 's1', expiresAt: new Date(0) })
    expect(await callerSubject(tokens(false), person, 'public.docs')).toEqual({ unavailable: { table: 'public.docs', reason: 'the access token names no sign-in session that is still open', hint: 'Sign in again.', ended: true } })
  })
})
