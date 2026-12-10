import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const source = readFileSync(path.join(import.meta.dirname, '../ios/Sources/ProtobaseMobile/Resources/public/protobase-push-provider.js'), 'utf8')

afterEach(() => vi.useRealTimers())

type Provider = {
  detect: () => Promise<boolean>
  permission: () => Promise<string>
  requestPermission: () => Promise<string>
  register: () => Promise<{ token: string; device: unknown }>
  unregister: () => Promise<void>
  taps: (receive: (data: unknown) => void) => () => Promise<void>
}

type Options = { platform?: string; plugins?: string[]; permission?: string; register?: 'token' | 'error' | 'silent' }

// Capacitor on `platform` with `plugins`, whose push plugin answers `register` as given, and the provider the file
// sets on its window.
const setup = ({ platform = 'android', plugins = ['PushNotifications', 'ProtobasePush'], permission = 'granted', register = 'token' }: Options = {}) => {
  const calls: string[] = []
  const listeners = new Map<string, (data: unknown) => void>()
  const emit = (event: string, data: unknown) => listeners.get(event)?.(data)
  const answers: Record<string, () => unknown> = {
    'PushNotifications.checkPermissions': () => ({ receive: permission }),
    'PushNotifications.requestPermissions': () => ({ receive: 'granted' }),
    'PushNotifications.register': () => {
      if (register === 'token') queueMicrotask(() => emit('registration', { value: 'ABC123' }))
      if (register === 'error') queueMicrotask(() => emit('registrationError', { error: 'no valid aps-environment entitlement' }))
    },
    'ProtobasePush.apns': () => ({ appId: 'com.example.shop', environment: 'sandbox' }),
  }
  const Capacitor = {
    getPlatform: () => platform,
    isPluginAvailable: (name: string) => plugins.includes(name),
    nativePromise: async (plugin: string, method: string) => {
      calls.push(`${plugin}.${method}`)
      return answers[`${plugin}.${method}`]?.()
    },
    addListener: (_plugin: string, event: string, callback: (data: unknown) => void) => {
      listeners.set(event, callback)
      return { remove: async () => void listeners.delete(event) }
    },
  }
  const window: { Capacitor: typeof Capacitor; protobasePushProvider?: Provider } = { Capacitor }
  new Function('window', source)(window)
  return { provider: window.protobasePushProvider!, calls, listeners, emit }
}

describe('protobase-push-provider.js', () => {
  it('has push on Android with the push plugin, and on iOS with ProtobasePush beside it', async () => {
    expect(await setup().provider.detect()).toBe(true)
    expect(await setup({ plugins: [] }).provider.detect()).toBe(false)
    expect(await setup({ platform: 'ios', plugins: ['PushNotifications'] }).provider.detect()).toBe(false)
    expect(await setup({ platform: 'ios' }).provider.detect()).toBe(true)
    expect(await setup({ platform: 'web' }).provider.detect()).toBe(false)
  })

  it("names Android's permission with a rationale as not asked yet", async () => {
    expect(await setup({ permission: 'prompt-with-rationale' }).provider.permission()).toBe('prompt')
    expect(await setup().provider.requestPermission()).toBe('granted')
  })

  it("registers Android's FCM token as an fcm device, listening no longer", async () => {
    const { provider, listeners } = setup()
    expect(await provider.register()).toEqual({ token: 'ABC123', device: { kind: 'fcm', token: 'ABC123' } })
    expect(listeners.size).toBe(0)
  })

  it("registers iOS's APNs token as an apns device in lowercase hex, for the app's bundle id and APNs environment", async () => {
    const { provider } = setup({ platform: 'ios' })
    expect(await provider.register()).toEqual({ token: 'ABC123', device: { kind: 'apns', token: 'abc123', appId: 'com.example.shop', environment: 'sandbox' } })
  })

  it('fails with the reason the push service refused the app', async () => {
    await expect(setup({ register: 'error' }).provider.register()).rejects.toMatchObject({ name: 'PushRegistrationError', message: 'no valid aps-environment entitlement' })
  })

  it('fails when the push service gives no token within 15 seconds', async () => {
    vi.useFakeTimers()
    const registering = setup({ register: 'silent' }).provider.register()
    const failed = expect(registering).rejects.toMatchObject({ name: 'PushTokenTimeout' })
    await vi.advanceTimersByTimeAsync(15_000)
    await failed
  })

  it('clears what the app shows and deletes the token on unregister', async () => {
    const { provider, calls } = setup()
    await provider.unregister()
    expect(calls).toEqual(['PushNotifications.removeAllDeliveredNotifications', 'PushNotifications.unregister'])
  })

  it("hands on each tap's data until stopped", async () => {
    const { provider, emit, listeners } = setup()
    const receive = vi.fn()
    const stop = provider.taps(receive)
    emit('pushNotificationActionPerformed', { notification: { data: { url: 'https://shop.example/orders/1' } } })
    expect(receive).toHaveBeenCalledWith({ url: 'https://shop.example/orders/1' })
    await stop()
    expect(listeners.size).toBe(0)
  })
})
