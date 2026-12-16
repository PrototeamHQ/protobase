/**
 * A release's statement, at `<base>/release.json`: `{ payload, signature }`, `payload` the lowercase hex of the JSON
 * `ReleaseBinding` and `signature`, when the app signs its releases, the lowercase hex of the SHA256withRSA of
 * `releaseStatementContext` followed by those decoded bytes. The base is the app's own origin, which serves the
 * release's files at their own paths, as it serves them on the web, or the root of Protobase's shell release site. It
 * is the one file that names the current release: the updater fetches it with `?t=<now>`, so no cache answers with an
 * older one, and takes the files its manifest lists.
 */
export const releaseStatementFile = 'release.json'

/** What a statement's signature covers ahead of its payload, so no other signed bytes read as a statement. */
export const releaseStatementContext = 'protobase-mobile-release\n'

/**
 * The manifest's name in an app's own files and in each release a device stores, which the updater compares a new
 * release's manifest with, to copy the files it holds already rather than download them.
 */
export const releaseManifestFile = 'capawesome-live-update-manifest.json'

/** A file of a release: its path in the app's files, its sha256 in lowercase hex and its size in bytes. */
export type ReleaseManifestEntry = { href: string; checksum: string; sizeInBytes: number }

/**
 * What a statement binds a release to: its `manifest`, every file the release holds, and its `order`, compared
 * element by element, as a device takes only a release above the one it runs. An app's own release names its
 * `appId` too, which a binary of another app refuses; Protobase's shell release names none, as it runs in every host
 * app, which pins its key.
 */
export type ReleaseBinding = { manifest: ReleaseManifestEntry[] } & ReleaseTarget

/** What a statement binds a release to beside its manifest (see `ReleaseBinding`). */
export type ReleaseTarget = { order: number[]; appId?: string }

// RFC 3986's unreserved characters, the only ones a path segment keeps as they are.
const encodeSegment = (segment: string) => encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

/**
 * The path of the file `href` under a release's base: each segment percent-encoded. The updater asks for a file
 * outside `assets/`, whose name says nothing of its content, with `?h=<its checksum>`, so a cache keyed on the URL
 * never answers with another version; the server and a static host look the file up by its path alone, and may keep
 * an answer to such a request for good.
 */
export const releaseFilePath = (href: string) => href.split('/').map(encodeSegment).join('/')

/** Whether the file `href` has a content-hashed name, which the updater asks for without a query. */
export const isHashedReleaseFile = (href: string) => href.startsWith('assets/')
