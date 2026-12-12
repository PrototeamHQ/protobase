// Pins the Protobase Realtime release protobase dev downloads: writes its version and the sha256 of each supported
// machine's asset, from the release's SHA256SUMS, into packages/cli/src/dev/realtime-release.json, failing when a
// supported machine's asset is not listed. `bun scripts/pin-realtime.mjs 0.1.0`; PROTOBASE_REALTIME_DOWNLOAD_URL
// replaces the download address, as it does for protobase dev.
import { pinRelease } from './pin-release.mjs'
import { realtimeTool } from '../packages/cli/src/dev/realtime-release.ts'

await pinRelease(realtimeTool, process.argv[2], new URL('../packages/cli/src/dev/realtime-release.json', import.meta.url))
