/**
 * A mobile app's release, which `protobase build` writes beside the app's public files and a host serves with them at
 * the app's own origin: `{ payload, signature }`, `payload` the lowercase hex of the JSON `ReleaseBinding` and
 * `signature` the lowercase hex of the SHA256withRSA of `releaseStatementContext` followed by those decoded bytes,
 * signed with the app's own key. It is the one file that names the current release; the app's live updater fetches
 * it, and then each file its manifest lists at that file's own path under the origin.
 */
export const releaseStatementFile = 'release.json'

/** What a statement's signature covers ahead of its payload, so no other signed bytes read as a statement. */
export const releaseStatementContext = 'protobase-mobile-release\n'

/** A file of a release: its path in the app's files, its sha256 in lowercase hex and its size in bytes. */
export type ReleaseManifestEntry = { href: string; checksum: string; sizeInBytes: number }

/**
 * What a statement binds a release to: its `manifest`, every file the release holds; its `order`, when it was built in
 * ms, as a device takes only a release newer than the one it runs; and the `appId` and native `fingerprint` of the
 * binaries it runs on, as a binary of another app, or of other native code, refuses it.
 */
export type ReleaseBinding = { manifest: ReleaseManifestEntry[]; order: number; appId: string; fingerprint: string }
