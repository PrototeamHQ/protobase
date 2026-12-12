import { describe, expect, it } from 'vitest'
import { devDevice } from './dev-device'

describe('devDevice', () => {
  it('runs no app without --ios or --android', () => {
    expect(devDevice({})).toBeUndefined()
  })

  it('takes the platform and its device flags', () => {
    expect(devDevice({ ios: true, target: 'SIM-1', team: 'ABCDE12345' })).toEqual({ platform: 'ios', target: 'SIM-1', team: 'ABCDE12345' })
    expect(devDevice({ android: true, target: 'emulator-5554' })).toEqual({ platform: 'android', target: 'emulator-5554' })
  })

  it('refuses --ios and --android together', () => {
    expect(() => devDevice({ ios: true, android: true })).toThrow('Pass --ios or --android, not both')
  })

  it('refuses a device flag without a platform', () => {
    expect(() => devDevice({ target: 'SIM-1' })).toThrow('--target is for the app protobase dev runs: pass it with --ios or --android')
    expect(() => devDevice({ team: 'ABCDE12345' })).toThrow('--team is for the app protobase dev runs: pass it with --ios or --android')
  })

  it('refuses --team on Android', () => {
    expect(() => devDevice({ android: true, team: 'ABCDE12345' })).toThrow('--team is for iOS')
  })
})
