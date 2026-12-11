import { serviceWorkerFile } from '@protobase/schema/internal'
import type { PushDevice, PushPermission, PushProvider } from './push-provider'

/** What Web Push uses of the page's window. */
export type PushWindow = Pick<Window & typeof globalThis, 'Notification' | 'navigator' | 'PushManager'>

// The key as the bytes `subscribe` takes everywhere.
const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0))

const permissionOf = (permission: NotificationPermission): PushPermission => (permission === 'default' ? 'prompt' : permission)

// A service worker, the Push API and notifications; an iPhone's Safari tab has no Push API.
const supports = (win: PushWindow) => 'serviceWorker' in win.navigator && 'PushManager' in win && 'Notification' in win

// The worker's registration, registering `/protobase.sw.js` first when there is none, as in `protobase dev`.
const workerRegistration = async (workers: ServiceWorkerContainer) => {
  if (!(await workers.getRegistration('/'))) await workers.register(`/${serviceWorkerFile}`)
  return workers.ready
}

const subscribe = async (registration: ServiceWorkerRegistration, key: string | undefined) => {
  if (!key) throw new Error("Web Push needs the app's VAPID public key")
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })
}

const webDevice = (subscription: PushSubscription): PushDevice => {
  const keys = subscription.toJSON().keys ?? {}
  return { kind: 'web', endpoint: subscription.endpoint, keys: { p256dh: keys.p256dh ?? '', auth: keys.auth ?? '' } }
}

const register = async (win: PushWindow, key: () => Promise<string | undefined>) => {
  const registration = await workerRegistration(win.navigator.serviceWorker)
  const subscription = (await registration.pushManager.getSubscription()) ?? (await subscribe(registration, await key()))
  return { token: subscription.endpoint, device: webDevice(subscription) }
}

// Closes what the worker showed, clears the app's badge and unsubscribes.
const unregister = async (win: PushWindow) => {
  const registration = await win.navigator.serviceWorker.getRegistration('/')
  for (const shown of (await registration?.getNotifications()) ?? []) shown.close()
  if ('clearAppBadge' in win.navigator) await win.navigator.clearAppBadge()
  const subscription = await registration?.pushManager.getSubscription()
  if (subscription) await subscription.unsubscribe()
}

/**
 * Web Push in `win` through the app's service worker, which shows each push and opens its taps. The browser has it
 * when it has the Push API and the app a VAPID public key, `key`, from `/meta`; the subscription's endpoint is the
 * token. The browser asks for the permission only during a click.
 */
export const webPushProvider = (win: PushWindow, key: () => Promise<string | undefined>): PushProvider => ({
  detect: async () => supports(win) && Boolean(await key()),
  permission: async () => permissionOf(win.Notification.permission),
  requestPermission: async () => permissionOf(await win.Notification.requestPermission()),
  register: () => register(win, key),
  unregister: () => unregister(win),
})
