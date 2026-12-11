import pinned from './changes-release.json' with { type: 'json' }
import { pinnedAssets, type PinnedRelease, type PinnedTool } from './pinned-tool'

/** The protobase-changes release protobase dev runs, as `scripts/pin-changes.mjs` pins it: its version and each asset's sha256. */
export const changesRelease: PinnedRelease = pinned

/** Where the releases' assets are, `<base>/v<version>/<asset>`; `PROTOBASE_CHANGES_DOWNLOAD_URL` replaces it, such as with a mirror. */
export const changesDownloadBase = 'https://github.com/PrototeamHQ/protobase-changes/releases/download'

/** The asset of every machine the release must have a build for. */
export const changesAssets = pinnedAssets('protobase-changes')

/** protobase-changes, the changes service protobase dev runs beside its relay. */
export const changesTool: PinnedTool = {
  name: 'protobase-changes',
  asset: 'protobase-changes',
  cache: 'changes',
  release: changesRelease,
  downloadBase: changesDownloadBase,
  binaryVariable: 'PROTOBASE_CHANGES_BINARY',
  downloadVariable: 'PROTOBASE_CHANGES_DOWNLOAD_URL',
  otherwise: 'or set realtime.relay.url to a running relay with its own changes service',
}
