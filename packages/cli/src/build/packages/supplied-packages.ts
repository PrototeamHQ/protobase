import { hostModuleIds } from '../../serve/host-module-ids'
import { packageName } from './package-dir'

// The packages whose modules a bundle gets where it is served (host-module-ids.ts), which a package loaded from disk
// gets from it too. Another package the CLI runs on, such as semver, is not among them, so a bundle carries its own.
export const suppliedPackages: ReadonlySet<string> = new Set(hostModuleIds.flatMap((id) => packageName(id) ?? []))
