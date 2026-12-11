import { describe, expect, it } from 'vitest'
import { backchannelLogoutEvent, logoutTokenProblem } from './logout-token'

const now = Date.parse('2026-08-01T00:00:00Z')
const iat = now / 1000
const claims = (changes: Record<string, unknown> = {}) => ({ iss: 'https://id.example', aud: 'https://shop.example.app', sub: 'person', sid: 'phone', jti: 'one', events: { [backchannelLogoutEvent]: {} }, iat, exp: iat + 120, ...changes })

describe('logoutTokenProblem', () => {
  it('is none for a logout token for this app alone', () => {
    expect(logoutTokenProblem(claims(), 'https://shop.example.app', now)).toBeUndefined()
  })

  it('refuses another or a second audience, and a token without the logout event, a sid or a jti', () => {
    expect(logoutTokenProblem(claims({ aud: ['https://shop.example.app', 'https://farm.example.app'] }), 'https://shop.example.app', now)).toBe('its audience is not this app alone')
    expect(logoutTokenProblem(claims(), 'https://farm.example.app', now)).toBe('its audience is not this app alone')
    expect(logoutTokenProblem(claims({ events: {} }), 'https://shop.example.app', now)).toBe('it has no logout event')
    expect(logoutTokenProblem(claims({ events: { [backchannelLogoutEvent]: true } }), 'https://shop.example.app', now)).toBe('it has no logout event')
    expect(logoutTokenProblem(claims({ sid: '' }), 'https://shop.example.app', now)).toBe('it has no sid')
    expect(logoutTokenProblem(claims({ jti: undefined }), 'https://shop.example.app', now)).toBe('it has no jti')
  })

  it('refuses what an ID token carries: a nonce or an address', () => {
    expect(logoutTokenProblem(claims({ nonce: 'n' }), 'https://shop.example.app', now)).toBe('it has a nonce')
    expect(logoutTokenProblem(claims({ email: 'ana@example.com' }), 'https://shop.example.app', now)).toBe('it has an email, as an ID token does')
  })

  it('refuses a token issued in the future or living over two minutes', () => {
    expect(logoutTokenProblem(claims({ iat: iat + 60, exp: iat + 120 }), 'https://shop.example.app', now)).toBe('it is issued in the future')
    expect(logoutTokenProblem(claims({ exp: iat + 600 }), 'https://shop.example.app', now)).toBe('it lives longer than 120 seconds')
  })
})
