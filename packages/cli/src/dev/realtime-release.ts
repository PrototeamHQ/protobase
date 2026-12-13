import pinned from './realtime-release.json' with { type: 'json' }
import { pinnedAsset, pinnedAssets, type PinnedRelease, type PinnedTool } from './pinned-tool'

/** The Protobase Realtime release protobase dev runs, as `scripts/pin-realtime.mjs` pins it: its version and each asset's sha256. */
export type RealtimeRelease = PinnedRelease

export const realtimeRelease: RealtimeRelease = pinned

/** Where the releases' assets are, `<base>/v<version>/<asset>`; `PROTOBASE_REALTIME_DOWNLOAD_URL` replaces it, such as with a mirror. */
export const realtimeDownloadBase = 'https://github.com/PrototeamHQ/protobase-realtime/releases/download'

/** The asset of every machine the release must have a build for. */
export const realtimeAssets = pinnedAssets('protobase-realtime')

/** The asset for `platform` and `arch`, such as `protobase-realtime-linux-amd64`; undefined for a machine the release has no build for. */
export const realtimeAsset = (platform: string, arch: string) => pinnedAsset('protobase-realtime', platform, arch)

/** Protobase Realtime, the relay protobase dev runs for an app the relay serves. */
export const realtimeTool: PinnedTool = {
  name: 'Protobase Realtime',
  asset: 'protobase-realtime',
  cache: 'realtime',
  release: realtimeRelease,
  downloadBase: realtimeDownloadBase,
  binaryVariable: 'PROTOBASE_REALTIME_BINARY',
  downloadVariable: 'PROTOBASE_REALTIME_DOWNLOAD_URL',
  otherwise: 'or set realtime.relay.url to a running relay',
}
