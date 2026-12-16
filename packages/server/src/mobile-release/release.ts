import { createHash, type KeyObject } from 'node:crypto'
import { releaseManifestFile, releaseStatementFile, type ReleaseManifestEntry, type ReleaseTarget } from '@protobase/schema/internal'
import { releaseStatement } from './release-statement'

/** A file of a release: its path inside the app's files, such as `assets/index-abc123.js`, and its bytes. */
export type ReleaseFile = { href: string; content: Uint8Array }

/**
 * A signed release of the app's files: its statement (`releaseStatementFile`), which holds the manifest, every file
 * by `href`, and its id, which names it on a device: the first 16 hex digits of the statement's sha256.
 */
export type MobileRelease = { id: string; statement: Uint8Array; files: Map<string, Uint8Array> }

/** How a release is signed: the key, and what its statement binds it to beside the manifest. */
export type ReleaseSigning = { key: KeyObject; binding: ReleaseTarget }

const sha256 = (content: Uint8Array) => createHash('sha256').update(content).digest('hex')

/** The updater's manifest of `files`: each one's `href`, sha256 in hex and size, in the order of their hrefs. */
export const releaseManifest = (files: ReleaseFile[]): ReleaseManifestEntry[] =>
  [...files]
    .sort((a, b) => (a.href < b.href ? -1 : a.href > b.href ? 1 : 0))
    .map(({ href, content }) => ({ href, checksum: sha256(content), sizeInBytes: content.byteLength }))

/** The id of the release whose statement is `statement`, as a device derives it from the bytes it fetched. */
export const releaseId = (statement: Uint8Array) => sha256(statement).slice(0, 16)

/**
 * The release of `files`, signed once here: its statement binds their manifest to `signing.binding`. The statement
 * sits beside the files, and a device keeps the manifest beside them, so no file of the app may have either name.
 */
export const composeRelease = (files: ReleaseFile[], signing: ReleaseSigning): MobileRelease => {
  for (const name of [releaseManifestFile, releaseStatementFile]) {
    if (files.some((file) => file.href === name)) throw new Error(`The app's files have a ${name}, the name of a file of the updater's: rename it`)
  }
  const statement = releaseStatement({ manifest: releaseManifest(files), ...signing.binding }, signing.key)
  return { id: releaseId(statement), statement, files: new Map(files.map(({ href, content }) => [href, content])) }
}
