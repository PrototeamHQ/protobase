import type { PushProvider } from './push-provider'

/** The `window` property a host app sets to its push provider before the page's scripts run. */
export const hostPushProviderKey = 'protobasePushProvider'

const methods = ['detect', 'permission', 'requestPermission', 'register', 'unregister'] as const

/**
 * The push provider the host app set on `win`, or `undefined` when it set none. One that lacks a method of
 * `PushProvider` is refused, naming what it lacks.
 */
export const hostPushProvider = (win: object): PushProvider | undefined => {
  const provider: unknown = Reflect.get(win, hostPushProviderKey)
  if (provider === undefined) return
  const missing = methods.filter((name) => typeof Reflect.get(Object(provider), name) !== 'function')
  if (missing.length > 0) throw new Error(`window.${hostPushProviderKey} is not a push provider: it lacks ${missing.join(', ')}`)
  return provider as PushProvider
}
