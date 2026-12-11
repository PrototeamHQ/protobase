import { afterEach, describe, expect, it, vi } from 'vitest'
import { deviceUserAgent, pushNotifications, sharedMeta } from './push-notifications'

afterEach(() => vi.unstubAllGlobals())

const devices = { register: vi.fn(), remove: vi.fn() }
const meta = async () => ({ appName: 'Shop' })
const user = () => ({ id: 'alice', own: true })

describe('pushNotifications', () => {
  it('goes through the provider the host app set, and hands on its taps', async () => {
    const stop = () => {}
    const taps = vi.fn(() => stop)
    vi.stubGlobal('window', { protobasePushProvider: { detect: async () => true, permission: async () => 'denied', requestPermission: async () => 'denied', register: vi.fn(), unregister: vi.fn(), taps } })
    vi.stubGlobal('navigator', { userAgent: 'Phone' })
    vi.stubGlobal('indexedDB', {})
    const push = pushNotifications({ inApp: true, devices, meta, user })
    expect(await push.state()).toBe('blocked')
    const receive = () => {}
    expect(push.taps(receive)).toBe(stop)
    expect(taps).toHaveBeenCalledWith(receive)
  })

  it('has Web Push where the host app set no provider, and no taps of its own', async () => {
    vi.stubGlobal('window', { navigator: {} })
    vi.stubGlobal('navigator', { userAgent: 'Browser' })
    vi.stubGlobal('indexedDB', {})
    const push = pushNotifications({ inApp: false, devices, meta, user })
    expect(await push.state()).toBe('unsupported')
    expect(push.taps(() => {})).toBeUndefined()
  })

  it('tells the iOS or Android app, where the bell explains an app without push', async () => {
    vi.stubGlobal('window', { navigator: {} })
    vi.stubGlobal('navigator', { userAgent: 'Phone' })
    vi.stubGlobal('indexedDB', {})
    const push = pushNotifications({ inApp: true, devices, meta, user })
    expect(await push.state()).toBe('unsupported')
    expect(push.inApp).toBe(true)
  })
})

describe('deviceUserAgent', () => {
  it('names the device as the server takes it, without control characters', () => {
    expect(deviceUserAgent('Test\u0007/1')).toBe('Test/1')
  })
})

describe('sharedMeta', () => {
  it('reads /meta once for every caller, and again after a read that failed', async () => {
    const meta = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({ appName: 'Shop' })
    const appMeta = sharedMeta(meta)
    await expect(appMeta()).rejects.toThrow('Offline')
    expect(await Promise.all([appMeta(), appMeta()])).toEqual([{ appName: 'Shop' }, { appName: 'Shop' }])
    expect(meta).toHaveBeenCalledTimes(2)
  })
})
