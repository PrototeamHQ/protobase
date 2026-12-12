import { changesTool } from './changes-release'
import { pinnedBinary, type PinnedBinaryOptions } from './pinned-binary'

/** The path of the protobase-changes binary protobase dev runs (see `pinnedBinary`). */
export const changesBinary = (options: PinnedBinaryOptions = {}) => pinnedBinary(changesTool, options)
