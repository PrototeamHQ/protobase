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
    const fetch = vi.fn<typeof globalThis.fetch>()
    expect(appLiveUpdater({ ...input, bridge: undefined, fetch })).toBeUndefined()
    expect(appLiveUpdater({ ...input, bridge: nativeBridge(['ProtobaseAuth']).bridge, fetch })).toBeUndefined()
  })

  it("asks the API the page names for its release's statement", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('', { status: 404 }))
    await appLiveUpdater({ ...input, bridge: nativeBridge(['LiveUpdate']).bridge, fetch })!.check()
    expect(fetch.mock.calls[0]![0]).toMatch(/^https:\/\/shop\.example\.com\/api\/mobile\/release\.json\?t=\d+$/)
  })

  it('only tells the plugin the files started without the API origin', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    const { bridge, nativePromise } = nativeBridge(['LiveUpdate'])
    const updater = appLiveUpdater({ apiOrigin: undefined, bridge, fetch })!
    await updater.ready()
    await updater.check()
    expect(fetch).not.toHaveBeenCalled()
    expect(nativePromise.mock.calls.map(([, method]) => method).filter((method) => !method.startsWith('get'))).toEqual(['ready'])
  })
})
