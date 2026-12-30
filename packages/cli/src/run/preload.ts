import { cliProtobaseIds, provideCliModules } from '../project/cli-modules'
import { hostModuleIds } from '../serve/host-module-ids'
import { provideHostModules } from '../serve/host-modules'

// Preloaded by `protobase run` into a bundled project's script, under Bun: its imports of the packages the serve
// runtime supplies get the CLI's own copies, as the runtime gives them to a bundle, and so does every other entry point
// of the @protobase packages, loaded when the script first imports it.
provideHostModules()
provideCliModules(cliProtobaseIds().filter((id) => !(hostModuleIds as readonly string[]).includes(id)))
