import type { KeyObject } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { MobileConfig } from '@protobase/server'
import { composeRelease, releaseOrder, withApiOrigin, type MobileRelease } from '@protobase/server/mobile-release'
import type { ServedSite } from './app'
import { siteFiles } from './site-files'

const loopback = ['localhost', '127.0.0.1', '[::1]']

/**
 * The API origin a release names, the app's URL (`url`), as the app's own files do by default: https, or plain
 * http to this machine only, as `protobase ios` and `android` allow it. `undefined` for any other, which no app calls.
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
}

/**
 * The release of the app's files a server offers its mobile app: every file the site serves, its SPA page naming the
 * API origin as the app's own files do, signed with the app's key, its statement binding it to its order and the app
 * id. None without a mobile section, the site's files (the API alone, whose files a host serves), an API origin an
 * app calls, a signing key or an order (a bundle that names no build time).
 */
export const servedRelease = async ({ site, mobile, issuer, signingKey }: ServedReleaseInput): Promise<MobileRelease | undefined> => {
  const origin = releaseOrigin(issuer)
  const order = site && releaseOrder(site)
  if (!mobile || !site || !origin || !signingKey || !order) return undefined
  const files = await Promise.all(
    (await siteFiles(site)).map(async ({ href, file }) => ({
      href,
      content: href === site.spa ? new TextEncoder().encode(withApiOrigin(await readFile(file, 'utf8'), origin)) : new Uint8Array(await readFile(file)),
    })),
  )
  return composeRelease(files, { key: signingKey, binding: { order, appId: mobile.appId } })
}
