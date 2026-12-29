import type { ConfigSource } from '../config/merge-config'
import { sourceFiles } from '../config/project-files'
import type { ImportModules } from '../config/read-config'
import type { ConfigEnv } from '@protobase/config'
import { checkModuleSqlTables } from './migrations'
import { composeModules } from './compose'
import { selectModules } from './selection'
import { readModuleSettings } from './settings'
import { installedModule, moduleFolder } from './source'
import { bundleProtobaseVersion } from '../version/project-version'

export const loadSourceModules = async (
  dir: string, sources: ConfigSource[], load: ImportModules,
  { command, env, adding, allowUnmetDependencies }: Pick<ConfigEnv, 'command' | 'env'> & { adding?: boolean; allowUnmetDependencies?: boolean },
) => {
  const version = bundleProtobaseVersion(dir)
  const installed = await readModuleSettings(dir)
  const selections = selectModules(sources, { installed, checkOptions: !adding })
  const merged = await composeModules(sources, (module) => sourceFiles(moduleFolder(module), load), version, (module) => installedModule(dir, module), { command, env, allowUnmetDependencies, selections })
  if (merged.appModules?.length) await checkModuleSqlTables(merged.appModules)
  return merged
}
