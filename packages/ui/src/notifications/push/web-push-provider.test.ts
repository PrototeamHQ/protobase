import { describe, expect, it, vi } from 'vitest'
import { webPushProvider, type PushWindow } from './web-push-provider'

type Options = { subscribed?: boolean; worker?: boolean; permission?: NotificationPermission; supported?: boolean }

// A browser with Web Push, its service worker registered or not, and its subscription.
const setup = ({ subscribed = false, worker = true, permission = 'default', supported = true }: Options = {}) => {
  const subscription = { endpoint: 'https://push.example/1', toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: vi.fn(async () => true) }
  const shown = { close: vi.fn() }
  const pushManager = { getSubscription: vi.fn(async () => (subscribed ? subscription : null)), subscribe: vi.fn(async () => subscription) }
  const registration = { pushManager, getNotifications: async () => [shown] }
  const serviceWorker = { getRegistration: vi.fn(async () => (worker ? registration : undefined)), register: vi.fn(async () => registration), ready: Promise.resolve(registration) }
  const Notification = { permission, requestPermission: vi.fn(async () => 'granted' as const) }
  const clearAppBadge = vi.fn(async () => {})
  const win = { navigator: { serviceWorker, clearAppBadge }, Notification, ...(supported && { PushManager: class {} }) } as unknown as PushWindow
  return { win, subscription, shown, pushManager, serviceWorker, clearAppBadge }
}

const key = async () => 'BAAA'

describe('webPushProvider', () => {
  it('has push only with the Push API and the app\'s VAPID key', async () => {
    expect(await webPushProvider(setup().win, key).detect()).toBe(true)
    expect(await webPushProvider(setup({ supported: false }).win, key).detect()).toBe(false)
    expect(await webPushProvider(setup().win, async () => undefined).detect()).toBe(false)
  })

  it('names a permission not asked yet as prompt, and asks the browser for it', async () => {
    const { win } = setup()
    const provider = webPushProvider(win, key)
    expect(await provider.permission()).toBe('prompt')
    expect(await provider.requestPermission()).toBe('granted')
  })

  it('subscribes with the VAPID key, registering the service worker first, and gives a web device of the endpoint', async () => {
    const { win, pushManager, serviceWorker } = setup({ worker: false })
    expect(await webPushProvider(win, key).register()).toEqual({ token: 'https://push.example/1', device: { kind: 'web', endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } } })
    expect(serviceWorker.register).toHaveBeenCalledWith('/protobase.sw.js')
    expect(pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: Uint8Array.from([4, 0, 0]) })
  })

  it('keeps the subscription the browser already has', async () => {
    const { win, pushManager } = setup({ subscribed: true })
    await webPushProvider(win, key).register()
    expect(pushManager.subscribe).not.toHaveBeenCalled()
  })

  it('closes what it showed, clears the badge and unsubscribes on unregister', async () => {
    const { win, subscription, shown, clearAppBadge } = setup({ subscribed: true })
    await webPushProvider(win, key).unregister()
    expect(shown.close).toHaveBeenCalled()
    expect(clearAppBadge).toHaveBeenCalled()
    expect(subscription.unsubscribe).toHaveBeenCalled()
  })
})
