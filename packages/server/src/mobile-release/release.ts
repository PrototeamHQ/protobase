import { createHash, type KeyObject } from 'node:crypto'
import { releaseStatementFile, type ReleaseManifestEntry } from '@protobase/schema/internal'
import { releaseStatement } from './release-statement'

/** A file of a release: its path inside the app's files, such as `assets/index-abc123.js`, and its bytes. */
export type ReleaseFile = { href: string; content: Uint8Array }

/**
 * The app's own key, which signs its release, and what the release is bound to beside its files: its order (when it
 * was built, in ms), its app and the native fingerprint of the binaries it runs on.
 */
export type ReleaseSigning = { key: KeyObject; order: number; appId: string; fingerprint: string }

const sha256 = (content: Uint8Array) => createHash('sha256').update(content).digest('hex')

/** The release's manifest of `files`: each one's `href`, sha256 in hex and size, in the order of their hrefs. */
export const releaseManifest = (files: ReleaseFile[]): ReleaseManifestEntry[] =>
  [...files]
    .sort((a, b) => (a.href < b.href ? -1 : a.href > b.href ? 1 : 0))
    .map(({ href, content }) => ({ href, checksum: sha256(content), sizeInBytes: content.byteLength }))

// What the app's live updater takes, on Android and iOS alike (ReleaseManifest): a release past them it refuses.
const maxFiles = 10_000
const maxFileBytes = 64 * 1024 * 1024
const maxTotalBytes = 256 * 1024 * 1024
const maxHrefBytes = 1024

/** `href` as a volume that ignores case and Unicode normalization sees it, as iOS folds it. */
const folded = (href: string) => href.normalize('NFC').toLowerCase()

/** Why the app's live updater would refuse a release of `files`, or `undefined` when it takes it. */
const releaseProblem = (files: ReleaseFile[]) => {
  if (files.length > maxFiles) return `it has ${files.length} files, and the app takes at most ${maxFiles}`
  const names = new Set([folded(releaseStatementFile)])
  let total = 0
  for (const { href, content } of files) {
    if (Buffer.byteLength(href) > maxHrefBytes) return `the path of ${href} is longer than ${maxHrefBytes} bytes`
    if (content.byteLength > maxFileBytes) return `${href} is larger than 64 MiB`
    if (names.has(folded(href))) return `${href} has the name of another file, or of ${releaseStatementFile}, but for case`
    names.add(folded(href))
    total += content.byteLength
  }
  if (total > maxTotalBytes) return 'its files are larger than 256 MiB together'
}

/**
 * The statement of the release of `files` (`releaseStatementFile`), which binds their manifest to `signing`'s order,
 * app and fingerprint and is signed with its key. It sits beside the files, so no file of the app may have its name,
 * in any case. A release the app's live updater would refuse it does not sign.
 */
export const composeRelease = (files: ReleaseFile[], { key, ...binding }: ReleaseSigning) => {
  const problem = releaseProblem(files)
  if (problem) throw new Error(`The mobile app cannot take this release: ${problem}`)
  return releaseStatement({ manifest: releaseManifest(files), ...binding }, key)
}
