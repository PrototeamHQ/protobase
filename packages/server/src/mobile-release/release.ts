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

/**
 * The statement of the release of `files` (`releaseStatementFile`), which binds their manifest to `signing`'s order,
 * app and fingerprint and is signed with its key. It sits beside the files, so no file of the app may have its name.
 */
export const composeRelease = (files: ReleaseFile[], { key, ...binding }: ReleaseSigning) => {
  if (files.some((file) => file.href === releaseStatementFile)) throw new Error(`The app's files have a ${releaseStatementFile}, the name of the mobile release's statement: rename it`)
  return releaseStatement({ manifest: releaseManifest(files), ...binding }, key)
}
