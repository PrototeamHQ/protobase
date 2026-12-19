import { describe, expect, it } from 'vitest'
import { readerOf } from '../reader-values'
import { checkedFacts, sessionFactsOf } from './session-facts'

const guest = (session: { user: { email?: string } }) => session.user.email?.endsWith('@guest.example.com') ?? false

describe('session facts', () => {
  it('are worked out from the session, those without a value left out', () => {
    const facts = { guest, plan: () => undefined }
    expect(sessionFactsOf({ user: { id: 'u', roles: [], email: 'ana@guest.example.com' } }, facts)).toEqual({ guest: true })
    expect(readerOf({ user: { id: 'u', roles: ['member'], email: 'bo@example.com' } }, facts)).toEqual({ id: 'u', roles: ['member'], facts: { guest: false } })
    expect(readerOf({ user: { id: 'u', roles: [] } })).not.toHaveProperty('facts')
  })

  it('take names a condition can read', () => {
    expect(() => checkedFacts({ isGuest: () => true })).toThrow('The app names the session facts "isGuest"')
  })
})
