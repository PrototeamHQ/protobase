// `@protobase/server/mobile-release`: what writes the mobile release of an app's files, apart from the main entry so
// the CLI's build, which writes a bundle's release.json, imports it without loading the server.
export { composeRelease, releaseManifest, type ReleaseFile, type ReleaseSigning } from './mobile-release/release'
export { mobileSigningKeyVariable, readSigningKey } from './mobile-release/signing-key'
export { nativeFingerprint } from './mobile-release/fingerprint'
export { apiOriginMetaOffset, appPageProblem } from './mobile-release/app-page'
