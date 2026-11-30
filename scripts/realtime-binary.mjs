// Fetches the pinned Protobase Realtime release's binary for this machine into the folder given, as protobase dev
// does, its sha256 checked, and prints its path. CI runs it before the tests against a real relay, with that folder
// cached under the pinned release, so a run downloads the binary only when the pin changes and a download that fails
// fails this step, not a test. A pin file of another checkout, such as an older release's
// packages/cli/src/dev/realtime-release.json, fetches the binary that checkout pins.
// `bun scripts/realtime-binary.mjs <folder> [pin file]`
import { readFileSync } from 'node:fs'
import { realtimeBinary } from '../packages/cli/src/dev/realtime-binary.ts'
import { realtimeRelease } from '../packages/cli/src/dev/realtime-release.ts'

const [cacheDir, pinFile] = process.argv.slice(2)
if (!cacheDir) throw new Error('usage: bun scripts/realtime-binary.mjs <folder> [pin file]')
const release = pinFile ? JSON.parse(readFileSync(pinFile, 'utf8')) : realtimeRelease

// The pinned binary whatever the environment names, as this step's output replaces it.
console.log(await realtimeBinary({ env: { ...process.env, PROTOBASE_REALTIME_BINARY: '' }, release, cacheDir }))
