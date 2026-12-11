import { describe, expect, it } from 'vitest'
import { sessionSignIn } from './session-sign-in'

describe('sessionSignIn', () => {
  it("is the provider, the token's sid as it states it and the device's name without the space around it", () => {
    expect(sessionSignIn('central', { sub: 'person', sid: ' phone ', device_name: " Sanne's phone " })).toEqual({ signInProvider: 'central', signInSid: ' phone ', deviceName: "Sanne's phone" })
  })

  it('is the provider alone for a token that states neither, or states them as anything but text', () => {
    expect(sessionSignIn('central', { sub: 'person' })).toEqual({ signInProvider: 'central' })
    expect(sessionSignIn('central', { sub: 'person', sid: '', device_name: 42 })).toEqual({ signInProvider: 'central' })
    expect(sessionSignIn('central', { sub: 'person', sid: 7, device_name: '  ' })).toEqual({ signInProvider: 'central' })
  })
})
