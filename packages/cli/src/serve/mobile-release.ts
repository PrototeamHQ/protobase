import type { KeyObject } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { MobileConfig } from '@protobase/server'
import { checkPageHead, composeRelease, nativeFingerprint, releaseOrder, type OfferedRelease } from '@protobase/server/mobile-release'
import type { ServedSite } from './app'
import { siteFiles } from './site-files'

const loopback = ['localhost', '127.0.0.1', '[::1]']

// The first native contract of @protobase/mobile whose binaries add the API origin to the app's page themselves.
const pageApiOriginContract = 19

/**
 * Whether the binaries of the native packages `native` names add the API origin to the app's page, which a release
 * no longer carries: those of a @protobase/mobile `native-<n>` from `pageApiOriginContract` on. A bundle built before
 * names an older one, and its release would leave those binaries without an API origin.
 */
export const addsPageApiOrigin = (native: Record<string, string>) => {
  const contract = /^native-(\d+)$/.exec(native['@protobase/mobile'] ?? '')
  return contract !== null && Number(contract[1]) >= pageApiOriginContract
}

/**
 * The origin a release is served from, the app's URL (`url`): https, or plain http to this machine only, as `protobase ios` and `android` allow it. `undefined` for any other, which no app calls.
 */
export const releaseOrigin = (issuer: string | undefined) => {
  if (issuer === undefined || !URL.canParse(issuer)) return undefined
  const url = new URL(issuer)
  if (url.protocol === 'https:' || (url.protocol === 'http:' && loopback.includes(url.hostname))) return url.origin
  return undefined
}

export type ServedReleaseInput = {
  site?: ServedSite
  mobile?: MobileConfig
  issuer?: string
  signingKey?: KeyObject
  serverVersion: string
  /** Whether the app has `notifications()`, with which its binaries compile native push in. */
  push?: boolean
}

/**
 * The release of the app's files a server offers its mobile app: every file the site serves, as built (the app's
 * native side names the API origin in its SPA page), for binaries of the fingerprint of the site's native packages, the project's
 * plugins and whether it has native push. Signed, its statement binds it to its order, the app id, that fingerprint and the server's Protobase version.
 * None without a mobile section, without the site's files (the API alone, whose files a host serves), a site that
 * names no native packages (a bundle built before them) or binaries that add the API origin to the page (see
 * addsPageApiOrigin), an API origin an app calls, or, signed, an order.
 */
export const servedRelease = async ({ site, mobile, issuer, signingKey, serverVersion, push = false }: ServedReleaseInput): Promise<OfferedRelease | undefined> => {
  const origin = releaseOrigin(issuer)
  if (!mobile || !site?.native || !addsPageApiOrigin(site.native) || !origin) return undefined
  const order = releaseOrder(site)
  if (signingKey && !order) return undefined
  const fingerprint = nativeFingerprint(site.native, mobile.plugins, { push })
  const files = await Promise.all(
    (await siteFiles(site)).map(async ({ href, file }) => ({ href, content: new Uint8Array(await readFile(file)) })),
  )
  const page = files.find(({ href }) => href === site.spa)
  if (page) checkPageHead(new TextDecoder().decode(page.content))
  const signing = signingKey && order && { key: signingKey, binding: { order, appId: mobile.appId, fingerprint, shellVersion: serverVersion } }
  return { ...composeRelease(files, signing), fingerprint, origin }
}
