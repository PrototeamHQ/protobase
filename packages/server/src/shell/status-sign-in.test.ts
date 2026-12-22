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

  it('gives each read the sign-in page makes at its path, with its query as text', () => {
    expect(statusSignIn({ notices: [{ text: 'A demo', when: '@data.demo.open = true' }], data: { demo: { function: 'demo-status', query: { app: 'sales', full: true } } } }, '/api')).toEqual({
      notices: [{ text: 'A demo', when: '@data.demo.open = true' }],
      data: { demo: { path: '/api/functions/demo-status', query: { app: 'sales', full: 'true' } } },
    })
  })

  it('is nothing without options', () => {
    expect(statusSignIn({}, '/api')).toBeUndefined()
  })
})
