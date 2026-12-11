import { reportError } from '../../app/error-reporting'
import { hostPushProvider } from './host-push-provider'
import { pushFlow, type PushFlowOptions } from './push-flow'
import { storagePushChoices } from './push-choices'
import type { PushProvider } from './push-provider'
import { indexedDbPushRecords } from './push-records'
import { webPushProvider } from './web-push-provider'

/**
 * Push in this page: whether it is on, turning it on from a click and off, keeping it with who is signed in, and the
 * taps on its notifications. `turnOff({ chosen: true })` is the user turning it off, which the app then never undoes
 * by itself. `inApp` is true in the iOS or Android app, where the bell says when the app has no push rather than
 * hiding it.
 */
export type PushNotifications = ReturnType<typeof pushFlow> & {
  taps: (receive: (data: unknown) => void) => (() => void) | undefined
  inApp: boolean
}

export type PushNotificationsOptions = Pick<PushFlowOptions, 'devices' | 'user' | 'waitMs'> & {
  /** The app's name and the VAPID public key browsers subscribe with, from `/meta`; no key means no Web Push. */
  meta: () => Promise<{ appName: string; webPushKey?: string }>
  inApp: boolean
}

/** `meta`, read once and shared, and read again after a read that failed. */
export const sharedMeta = (meta: PushNotificationsOptions['meta']) => {
  let read: ReturnType<typeof meta> | undefined
  const forgetFailed = (error: unknown) => {
    read = undefined
    throw error
  }
  return () => (read ??= meta().catch(forgetFailed))
}

/** The user agent a device registers with, as the server takes it: no control characters, at most 512 characters. */
export const deviceUserAgent = (userAgent: string) => userAgent.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 512)

// Push where the page has no window: everything answers `unsupported` and changes nothing.
const noPush: PushNotifications = {
  state: async () => 'unsupported',
  turnOn: async () => 'unsupported',
  turnOff: async () => {},
  forget: async () => {},
  adopt: async () => {},
  taps: () => undefined,
  inApp: false,
}

/**
 * The push of this page, the one place its provider is chosen: the one the host app set on the window
 * (`hostPushProvider`), else Web Push.
 */
export const pushNotifications = ({ meta, inApp, ...options }: PushNotificationsOptions): PushNotifications => {
  if (typeof window === 'undefined') return noPush
  const appMeta = sharedMeta(meta)
  const provider: PushProvider = hostPushProvider(window) ?? webPushProvider(window, async () => (await appMeta()).webPushKey)
  const flow = pushFlow({
    ...options,
    provider,
    records: indexedDbPushRecords(),
    choices: storagePushChoices(() => localStorage),
    userAgent: deviceUserAgent(navigator.userAgent),
    appName: async () => (await appMeta()).appName,
    report: reportError,
  })
  return { ...flow, taps: (receive) => provider.taps?.(receive), inApp }
}
