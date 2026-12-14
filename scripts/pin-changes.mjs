// Pins the protobase-changes release protobase dev downloads: writes its version and the sha256 of each supported
// machine's asset, from the release's SHA256SUMS, into packages/cli/src/dev/changes-release.json, failing when a
// supported machine's asset is not listed. `bun scripts/pin-changes.mjs 0.1.1`; PROTOBASE_CHANGES_DOWNLOAD_URL
// replaces the download address, as it does for protobase dev.
import { pinRelease } from './pin-release.mjs'
import { changesTool } from '../packages/cli/src/dev/changes-release.ts'

await pinRelease(changesTool, process.argv[2], new URL('../packages/cli/src/dev/changes-release.json', import.meta.url))
