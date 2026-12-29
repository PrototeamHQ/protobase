import { describe, expect, it } from 'vitest'
import { defaultSignInPolicy } from '../sign-in-policy'
import { deviceDemand, isEnough } from './device-demand'

const account = { twoFactor: false, passkeys: 0, roles: ['editor'] }

describe('what the app asks for a device', () => {
  it('asks nothing of someone with one role and no second step', () => {
    expect(deviceDemand(defaultSignInPolicy, account)).toEqual({ missing: [], needed: undefined })
  })

  it('asks for the choice of several roles, the second step, or a required passkey, whichever is most', () => {
    const several = { ...account, roles: ['editor', 'reader'] }
    expect(deviceDemand(defaultSignInPolicy, several).needed).toBe('session')
    expect(deviceDemand(defaultSignInPolicy, { ...several, twoFactor: true }).needed).toBe('second-step')
    expect(deviceDemand({ ...defaultSignInPolicy, passkey: 'required' }, { ...several, twoFactor: true, passkeys: 1 }).needed).toBe('passkey')
  })

  it('names what the app requires and the person has not set up', () => {
    expect(deviceDemand({ ...defaultSignInPolicy, twoFactor: 'required' }, account).missing).toEqual(['twoFactor'])
    expect(deviceDemand({ ...defaultSignInPolicy, passkey: 'required' }, account).missing).toEqual(['passkey'])
  })
})

it('takes a stronger proof for a weaker one, never the other way', () => {
  expect([isEnough('passkey', 'second-step'), isEnough('second-step', 'session'), isEnough('second-step', 'second-step')]).toEqual([true, true, true])
  expect([isEnough('second-step', 'passkey'), isEnough('session', 'second-step')]).toEqual([false, false])
})
