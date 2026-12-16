import { mobileReleaseBasePath } from '@protobase/schema/internal'
import type { NativeBridge } from '../native-auth-fetch'
import { nativeSplash } from '../native-splash'
import { createLiveUpdater } from './live-updater'
import { checkRelease } from './release-check'

export type AppLiveUpdaterInput = {
  bridge: NativeBridge | undefined
  /** The origin of the API the app calls, which serves its releases. */
  apiOrigin: string | undefined
  fetch: typeof globalThis.fetch
}

/**
 * The live updater of the app the page runs in: `undefined` in a browser, and in an iOS or Android binary without the
 * live updater, such as one built without `mobile.publicKey`. Without the API origin the page names it only tells the
 * plugin the files started.
 */
export const appLiveUpdater = ({ bridge, apiOrigin, fetch }: AppLiveUpdaterInput) => {
  if (!bridge?.Exception || !bridge.isPluginAvailable('LiveUpdate')) return
  const check = async () => (apiOrigin ? checkRelease(fetch, { apiOrigin, now: Date.now }) : undefined)
  return createLiveUpdater({ bridge: { nativePromise: bridge.nativePromise.bind(bridge), Exception: bridge.Exception }, check, releaseBase: `${apiOrigin}${mobileReleaseBasePath}`, splash: nativeSplash(bridge) })
}
