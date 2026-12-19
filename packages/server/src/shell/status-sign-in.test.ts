import { describe, expect, it } from 'vitest'
import { statusSignIn } from './status-sign-in'

describe('statusSignIn', () => {
  it('gives each function to redeem with at its path', () => {
    expect(statusSignIn({ prefill: { email: 'demo@example.com' }, redeem: [{ param: 'access', function: 'redeem' }], notices: [{ text: 'A demo' }] }, '/api')).toEqual({
      prefill: { email: 'demo@example.com' },
      redeem: [{ param: 'access', path: '/api/functions/redeem' }],
      notices: [{ text: 'A demo' }],
    })
  })

  it('is nothing without options', () => {
    expect(statusSignIn({}, '/api')).toBeUndefined()
  })
})
