import { pinnedBinary, type PinnedBinaryOptions } from './pinned-binary'
import { realtimeTool } from './realtime-release'

/** The path of the Protobase Realtime binary protobase dev runs (see `pinnedBinary`). */
export const realtimeBinary = (options: PinnedBinaryOptions = {}) => pinnedBinary(realtimeTool, options)
