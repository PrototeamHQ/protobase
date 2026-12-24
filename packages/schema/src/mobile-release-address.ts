/** The UTF-8 JSON binding served byte for byte from the release base and kept in the bundle folder. */
export const releaseStatementFile = 'release.json'

/** The detached signature stored beside the statement, as the same ASCII text sent in its response header. */
export const releaseSignatureFile = 'release.json.sig'
export const releaseSignatureHeader = 'Protobase-Release-Signature'
export const releaseSignatureEncoding = 'hex'

/** Whether text is a nonempty lowercase hex signature, with two digits per byte and no whitespace. */
export const isReleaseSignature = (value: string) => value.length > 0 && value.length % 2 === 0 && !/[^0-9a-f]/.test(value)

/** The UTF-8 context preceding the exact statement bytes in the RSA PKCS#1 v1.5 signature with SHA-256. */
export const releaseStatementContext = 'protobase-mobile-release\n'

/** A file of a release: its path in the app's files, its sha256 in lowercase hex and its size in bytes. */
export type ReleaseManifestEntry = { href: string; checksum: string; sizeInBytes: number }

/**
 * What a statement binds a release to: its `manifest`, every file the release holds; its `order`, when it was built in
 * ms, as a device takes only a release newer than the one it runs; and the `appId` and native `fingerprint` of the
 * binaries it runs on, as a binary of another app, or of other native code, refuses it.
 */
export type ReleaseBinding = { manifest: ReleaseManifestEntry[]; order: number; appId: string; fingerprint: string }
