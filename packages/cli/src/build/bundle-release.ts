import type { KeyObject } from 'node:crypto'
import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { releaseStatementFile } from '@protobase/schema/internal'
import { composeRelease, releaseOrder } from '@protobase/server/mobile-release'
import type { BundleMobile } from '../bundle/manifest'

const filesIn = async (dir: string) =>
  (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))

export type BundleReleaseInput = {
  publicDir: string
  mobile: BundleMobile
  builtAt: number
  /** The app's own `PROTOBASE_MOBILE_SIGNING_KEY`; without it the release is unsigned. */
  signingKey?: KeyObject
}

/**
 * Writes the mobile app's release into the bundle's public folder: `release.json`, the statement of every file there as
 * built, bound to the build's order and the app id, signed with the app's key when it has one. A host serves the
 * folder as it is, so the app's live updater takes the same files the web gets, at the app's own origin. It replaces
 * the statement an earlier build into the same folder left.
 */
export const writeBundleRelease = async ({ publicDir, mobile, builtAt, signingKey }: BundleReleaseInput) => {
  const statementPath = path.join(publicDir, releaseStatementFile)
  await rm(statementPath, { force: true })
  const files = await Promise.all((await filesIn(publicDir)).map(async (href) => ({ href, content: new Uint8Array(await readFile(path.join(publicDir, href))) })))
  const order = releaseOrder({ builtAt })
  if (!order) throw new Error('The bundle names no build time to order its release by')
  const release = composeRelease(files, { ...(signingKey && { key: signingKey }), binding: { order, appId: mobile.appId } })
  await writeFile(statementPath, release.statement)
  return release
}
