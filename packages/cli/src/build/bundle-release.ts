import type { KeyObject } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { releaseSignatureFile, releaseStatementFile } from '@protobase/schema/internal'
import { appPageProblem, composeRelease, nativeFingerprint } from '@protobase/server/mobile-release'
import type { BundleMobile } from '../bundle/manifest'

const filesIn = async (dir: string) =>
  (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))

export type BundleReleaseInput = {
  publicDir: string
  /** The bundle's SPA page inside `publicDir`, in which the app names its API origin. */
  spa: string
  appId: string
  mobile: BundleMobile
  /** The native packages the app's shell runs on (`pinnedNative`). */
  native: Record<string, string>
  builtAt: number
  /** The app's own `PROTOBASE_MOBILE_SIGNING_KEY`. */
  signingKey: KeyObject
}

/**
 * Writes the mobile app's release into the bundle's public folder: `release.json`, the statement of every file there as
 * built, bound to the build time as its order, to the app id and to the native fingerprint of the app's binaries, as
 * `protobase ios` and `android` compute it. The detached signature sits beside it in `release.json.sig`; the host
 * sends that value with the statement. A page the app cannot name its API origin in stops the build.
 */
export const writeBundleRelease = async ({ publicDir, spa, appId, mobile, native, builtAt, signingKey }: BundleReleaseInput) => {
  const files = await Promise.all((await filesIn(publicDir)).map(async (href) => ({ href, content: new Uint8Array(await readFile(path.join(publicDir, href))) })))
  const page = files.find((file) => file.href === spa)
  const problem = page ? appPageProblem(page.content) : `the bundle has no ${spa}`
  if (problem) throw new Error(`The mobile app's release cannot be written: ${problem}`)
  const { bytes, signature } = composeRelease(files, { key: signingKey, order: builtAt, appId, fingerprint: nativeFingerprint(native, mobile.plugins, { push: mobile.push ?? false }) })
  await writeFile(path.join(publicDir, releaseStatementFile), bytes)
  await writeFile(path.join(publicDir, releaseSignatureFile), signature)
}
