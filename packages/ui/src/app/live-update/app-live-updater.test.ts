import { describe, expect, it, vi } from 'vitest'
import type { NativeBridge } from '../native-auth-fetch'
import { appLiveUpdater } from './app-live-updater'

class Refused extends Error {}

const nativeBridge = (plugins: string[]) => {
  const nativePromise = vi.fn(async (_plugin: string, method: string) => (method === 'downloadBundle' ? { bundleId: 'b' } : method.startsWith('get') ? { bundleId: null } : undefined))
  const bridge: NativeBridge = { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: (name) => plugins.includes(name), nativePromise, addListener: () => ({ remove: async () => {} }), Exception: Refused }
  return { bridge, nativePromise }
}

describe('appLiveUpdater', () => {
  it('is none in a browser, and in a binary without the live updater', () => {
    expect(appLiveUpdater(undefined)).toBeUndefined()
    expect(appLiveUpdater(nativeBridge(['ProtobaseAuth']).bridge)).toBeUndefined()
  })

  it("has the binary's LiveUpdate take the release its origin serves, naming nothing itself", async () => {
    const { bridge, nativePromise } = nativeBridge(['LiveUpdate'])
    await appLiveUpdater(bridge)!.check()
    expect(nativePromise.mock.calls.filter(([, method]) => !method.startsWith('get'))).toEqual([
      ['LiveUpdate', 'downloadBundle', {}],
      ['LiveUpdate', 'setNextBundle', { bundleId: 'b' }],
    ])
  })
})
