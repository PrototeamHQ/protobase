import { reportError } from '../../app/error-reporting'
import type { NativeBridge } from '../../app/native-auth-fetch'
import { nativeDevice } from './native-device'
import { nativePush } from './native-push'
import { deviceUserAgent, windowPushBrowser } from './push-browser'
import { permissionAsked } from './permission-asked'
import { storagePushChoices } from './push-choices'
import { indexedDbPushRecords } from './push-records'
import { webPush, type WebPush, type WebPushOptions } from './web-push'

/**
 * Push in this page: whether it is on, turning it on from a click and off, and keeping it with who is signed in.
 * `turnOff({ chosen: true })` is the user turning it off, which the app then never undoes by itself. `inApp` is true in
 * the iOS or Android app, where the bell says when the app's build has no push rather than hiding it.
 */
export type PushNotifications = Omit<WebPush, 'turnOff'> & { turnOff: (options?: { chosen?: boolean }) => Promise<void>; inApp: boolean }

// Push where the page has none: everything answers `unsupported` and changes nothing.
const noPush = (inApp: boolean): PushNotifications => ({
  state: async () => 'unsupported',
  turnOn: async () => 'unsupported',
  turnOff: async () => {},
  forget: async () => {},
  adopt: async () => {},
  inApp,
})

/**
 * The push of this page, the one place its transport is chosen: Web Push in a browser; FCM in the Android app and APNs
 * in the iOS app (`nativeBridge`) when its build compiled native push in (`nativeDevice`); none where the page has no
 * window.
 */
export const pushNotifications = ({ nativeBridge, ...options }: Omit<WebPushOptions, 'browser' | 'records'> & { nativeBridge?: NativeBridge }): PushNotifications => {
  if (typeof window === 'undefined') return noPush(false)
  if (nativeBridge) {
    const device = nativeDevice(nativeBridge)
    if (!device) return noPush(true)
    const { devices, user, waitMs } = options
    const push = nativePush({ bridge: nativeBridge, device, records: indexedDbPushRecords(), choices: storagePushChoices(() => localStorage), permissionAsked: permissionAsked(nativeBridge.getPlatform(), navigator.userAgent), devices, user, userAgent: deviceUserAgent(navigator.userAgent), report: reportError, ...(waitMs !== undefined && { waitMs }) })
    return { ...push, inApp: true }
  }
  const browser = windowPushBrowser()
  if (!browser.supported) return noPush(false)
  return { ...webPush({ ...options, browser, records: indexedDbPushRecords() }), inApp: false }
}
