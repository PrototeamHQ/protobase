import type { NativeBridge } from '../native-auth-fetch'
import { nativeSplash } from '../native-splash'
import { createLiveUpdater } from './live-updater'
import { checkRelease } from './release-check'

export type AppLiveUpdaterInput = {
  bridge: NativeBridge | undefined
  /** The origin of the API the app calls, which serves its releases among its files. */
  apiOrigin: string | undefined
}

/**
 * The live updater of the app the page runs in: `undefined` in a browser, and in an iOS or Android binary without the
 * live updater. Without the API origin the page names it only tells the plugin the files started.
 */
export const appLiveUpdater = ({ bridge, apiOrigin }: AppLiveUpdaterInput) => {
  if (!bridge?.Exception || !bridge.isPluginAvailable('LiveUpdate')) return
  const nativePromise = bridge.nativePromise.bind(bridge)
  const check = async () => (apiOrigin ? checkRelease({ nativePromise }) : undefined)
  return createLiveUpdater({ bridge: { nativePromise, Exception: bridge.Exception }, check, releaseBase: `${apiOrigin}`, splash: nativeSplash(bridge) })
}
