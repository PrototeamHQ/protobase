import { describe, expect, it } from 'vitest'
import { hostPushProvider } from './host-push-provider'

const provider = { detect: async () => true, permission: async () => 'granted', requestPermission: async () => 'granted', register: async () => ({}), unregister: async () => {} }

describe('hostPushProvider', () => {
  it('is the provider the host app set on the window', () => {
    expect(hostPushProvider({ protobasePushProvider: provider })).toBe(provider)
  })

  it('is none where the host app set none', () => {
    expect(hostPushProvider({})).toBeUndefined()
  })

  it('refuses a provider that lacks a method, naming it', () => {
    const { unregister: _, ...partial } = provider
    expect(() => hostPushProvider({ protobasePushProvider: partial })).toThrow('window.protobasePushProvider is not a push provider: it lacks unregister')
    expect(() => hostPushProvider({ protobasePushProvider: null })).toThrow('it lacks detect, permission, requestPermission, register, unregister')
  })
})
