/** A pinned release of a tool protobase dev runs: its version and each asset's sha256. */
export type PinnedRelease = { version: string; sha256: Record<string, string> }

/** A tool protobase dev downloads from its pinned release and runs, such as Protobase Realtime. */
export type PinnedTool = {
  /** Its name in messages, such as `Protobase Realtime`. */
  name: string
  /** Its assets' name before the machine, such as `protobase-realtime`. */
  asset: string
  /** The folder of the user's cache folder its versions are kept in, under `protobase`. */
  cache: string
  release: PinnedRelease
  /** Where the releases' assets are, `<base>/v<version>/<asset>`. */
  downloadBase: string
  /** The variable naming a binary of the developer's own, run unchecked instead. */
  binaryVariable: string
  /** The variable replacing `downloadBase`, such as with a mirror. */
  downloadVariable: string
  /** The way around a machine without a build, after the binary of one's own. */
  otherwise: string
}

// Node's platform and architecture, by the names the releases' assets carry.
const goos: Record<string, string> = { linux: 'linux', darwin: 'darwin', win32: 'windows' }
const goarch: Record<string, string> = { x64: 'amd64', arm64: 'arm64' }

/** The asset of every machine a release of `asset` must have a build for. */
export const pinnedAssets = (asset: string) => [`${asset}-linux-amd64`, `${asset}-linux-arm64`, `${asset}-darwin-amd64`, `${asset}-darwin-arm64`, `${asset}-windows-amd64.exe`]

/** The asset of `asset` for `platform` and `arch`, such as `protobase-realtime-linux-amd64`; undefined for a machine without a build. */
export const pinnedAsset = (asset: string, platform: string, arch: string) => {
  const os = goos[platform]
  const cpu = goarch[arch]
  if (!os || !cpu) return
  const name = `${asset}-${os}-${cpu}${os === 'windows' ? '.exe' : ''}`
  return pinnedAssets(asset).includes(name) ? name : undefined
}
