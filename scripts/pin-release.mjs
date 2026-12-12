// Writes the pinned release of a tool protobase dev downloads, from the SHA256SUMS of `version`, into `file`; the
// tool's download variable replaces its download address. Shared by pin-realtime.mjs and pin-changes.mjs.
import { writeFileSync } from 'node:fs'
import semver from 'semver'
import { releaseFromSums } from '../packages/cli/src/dev/pinned-sums.ts'

export const pinRelease = async (tool, given, file) => {
  const version = semver.valid(given ?? '')
  if (!version) throw new Error(`usage: bun scripts/pin-${tool.cache}.mjs <x.y.z>`)
  const url = `${process.env[tool.downloadVariable] || tool.downloadBase}/v${version}/SHA256SUMS`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered HTTP ${response.status}`)
  writeFileSync(file, `${JSON.stringify(releaseFromSums(tool, version, await response.text()), null, 2)}\n`)
}
