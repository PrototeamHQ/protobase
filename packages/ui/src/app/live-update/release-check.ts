/** The part of the native bridge the check calls: the LiveUpdate plugin's `fetchRelease`. */
export type ReleaseCheckBridge = { nativePromise(plugin: string, method: string, options: object): Promise<unknown> }

const releaseIdPattern = /^[0-9a-f]{16}$/

/**
 * The id of the release the app's server serves now, the first 16 hex digits of the sha256 of its `release.json`, a
 * plain file at the app's origin. The native updater reads it, as the page's own fetch would need the host to allow
 * the app's origin, and asks with `?t=<now>` so that no cache answers with an older one. `undefined` for anything but
 * a statement it read: a 404 without a release, a 503 while the server starts, no network or the timeout, or a binary
 * whose updater cannot tell, after which the app keeps the files it runs. The statement is not checked here, only
 * when the updater downloads the release.
 */
export const checkRelease = async (bridge: ReleaseCheckBridge): Promise<string | undefined> => {
  try {
    const { bundleId } = ((await bridge.nativePromise('LiveUpdate', 'fetchRelease', {})) ?? {}) as { bundleId?: unknown }
    return typeof bundleId === 'string' && releaseIdPattern.test(bundleId) ? bundleId : undefined
  } catch {
    return undefined
  }
}
