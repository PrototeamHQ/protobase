import type { NativeBridge } from '../native-auth-fetch'
import { nativeSplash } from '../native-splash'
import { createLiveUpdater } from './live-updater'

/**
 * The live updater of the app the page runs in: `undefined` in a browser, and in an iOS or Android binary without the
 * live updater, such as one built without `mobile.publicKey`. The binary knows where its releases come from, the app's
 * own origin, so the page names nothing.
 */
export const appLiveUpdater = (bridge: NativeBridge | undefined) => {
  if (!bridge?.Exception || !bridge.isPluginAvailable('LiveUpdate')) return
  return createLiveUpdater({ bridge: { nativePromise: bridge.nativePromise.bind(bridge), Exception: bridge.Exception }, splash: nativeSplash(bridge) })
}
