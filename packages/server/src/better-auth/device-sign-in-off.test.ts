import { describe, expect, it } from 'vitest'
import { withoutDeviceSignIn } from './device-sign-in-off'

describe('a platform provider that signs in devices', () => {
  const phone = { provider: 'phone', devices: true }
  const github = { provider: 'github', devices: false }

  it('is left out while the device module is off, with a note naming the setting', () => {
    const { offered, notes } = withoutDeviceSignIn([github, phone], ['auth'])
    expect(offered).toEqual([github])
    expect(notes).toEqual([expect.stringContaining('The platform sign-in provider "phone" signs in devices, which auth.signInDevices turns on, so the app does not offer it: to offer it, turn on auth.signInDevices')])
  })

  it('is offered with the module on', () => {
    expect(withoutDeviceSignIn([github, phone], ['auth', 'platform_devices'])).toEqual({ offered: [github, phone], notes: [] })
  })

  it('leaves providers of no devices as they are', () => {
    expect(withoutDeviceSignIn([github], ['auth'])).toEqual({ offered: [github], notes: [] })
  })
})
