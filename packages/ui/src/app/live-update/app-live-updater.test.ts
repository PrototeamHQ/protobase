import { describe, expect, it, vi } from 'vitest'
import type { NativeBridge } from '../native-auth-fetch'
import { appLiveUpdater } from './app-live-updater'

class Refused extends Error {}

const nativeBridge = (plugins: string[]) => {
  const nativePromise = vi.fn(async (_plugin: string, method: string) => (method.startsWith('get') ? { bundleId: null } : undefined))
  const bridge: NativeBridge = { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: (name) => plugins.includes(name), nativePromise, addListener: () => ({ remove: async () => {} }), Exception: Refused }
  return { bridge, nativePromise }
}

const input = { apiOrigin: 'https://shop.example.com' }

describe('appLiveUpdater', () => {
  it('is none in a browser, and in a binary without the live updater', () => {
    expect(appLiveUpdater({ ...input, bridge: undefined })).toBeUndefined()
    expect(appLiveUpdater({ ...input, bridge: nativeBridge(['ProtobaseAuth']).bridge })).toBeUndefined()
  })

  it("asks the native updater for the release the app's origin serves", async () => {
    const { bridge, nativePromise } = nativeBridge(['LiveUpdate'])
    await appLiveUpdater({ ...input, bridge })!.check()
    expect(nativePromise).toHaveBeenCalledWith('LiveUpdate', 'fetchRelease', {})
  })

  it('only tells the plugin the files started without the API origin', async () => {
    const { bridge, nativePromise } = nativeBridge(['LiveUpdate'])
    const updater = appLiveUpdater({ apiOrigin: undefined, bridge })!
    await updater.ready()
    await updater.check()
    expect(nativePromise.mock.calls.map(([, method]) => method).filter((method) => !method.startsWith('get'))).toEqual(['ready'])
  })
})
