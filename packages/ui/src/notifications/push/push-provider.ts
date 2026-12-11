import type { ApnsDeviceRegistration, FcmDeviceRegistration, RelayDeviceRegistration, WebDeviceRegistration } from '@protobase/client'

/** Whether the page may show notifications: not asked yet, allowed, or refused. */
export type PushPermission = 'prompt' | 'granted' | 'denied'

/** The device the server saves for a registration, without the user agent and user, which the shell adds. */
export type PushDevice =
  | Omit<WebDeviceRegistration, 'userAgent' | 'userId'>
  | Omit<FcmDeviceRegistration, 'userAgent' | 'userId'>
  | Omit<ApnsDeviceRegistration, 'userAgent' | 'userId'>
  | Omit<RelayDeviceRegistration, 'userAgent' | 'userId'>

/**
 * Where the page's push comes from: Web Push in a browser, or the provider a host app sets at
 * `window.protobasePushProvider` (see `hostPushProvider`). It only talks to its push service; the shell decides who
 * push is on for. A `register` the push service refused rejects with an error named `PushRegistrationError`, and one
 * that got no answer in time with an error named `PushTokenTimeout`, so the bell can say which.
 */
export type PushProvider = {
  /** Whether push works here at all. */
  detect: () => Promise<boolean>
  permission: () => Promise<PushPermission>
  /** Asks the person when they have not answered yet, and answers the permission. */
  requestPermission: () => Promise<PushPermission>
  /** Registers at the push service: `token` names the registration, `device` is what the server sends to. */
  register: () => Promise<{ token: string; device: PushDevice }>
  /** Ends the registration at the push service and clears the notifications it showed. */
  unregister: () => Promise<void>
  /** Hands `receive` the data of each tapped notification until the answered function is called; absent where the page does not open taps itself. */
  taps?: (receive: (data: unknown) => void) => () => void
}
