import { describe, expect, it } from 'vitest'
import { anonymousSession } from '../anonymous'
import type { Session } from '../types'
import { withSupabaseCallers } from './caller-session'
import type { Caller } from './resolve-caller'

const own: Session = { user: { id: 'u1', roles: ['user'] }, signIn: { session: 's1', staff: false } }
const sessionOf = (caller: Caller, headers: Record<string, string> = { apikey: 'key' }) => withSupabaseCallers(async () => own, async () => caller)(new Request('http://app.test/api/relay/ticket', { method: 'POST', headers }))

describe('withSupabaseCallers', () => {
  it('admits a request without the apikey header as the app itself does', async () => {
    expect(await sessionOf({ role: 'anon', claims: { role: 'anon' } }, {})).toBe(own)
  })

  it("gives a person's access token the sign-in session it names, and the publishable key alone a visitor's", async () => {
    expect(await sessionOf({ role: 'authenticated', claims: { sub: 'u2', session_id: 's2' } })).toEqual({ user: { id: 'u2', roles: [] }, signIn: { session: 's2', staff: false } })
    expect(await sessionOf({ role: 'authenticated', claims: { sub: 'u2' } })).toEqual({ user: { id: 'u2', roles: [] } })
    expect(await sessionOf({ role: 'anon', claims: { role: 'anon' } })).toEqual(anonymousSession())
  })

  it('refuses the secret key, which is no one', async () => {
    await expect(sessionOf({ role: 'app', claims: { role: 'service_role' } })).rejects.toMatchObject({ status: 403 })
  })
})
