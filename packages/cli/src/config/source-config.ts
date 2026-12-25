import path from 'node:path'
import type { ConfigCommand, ProtobaseConfig } from '@protobase/config'
import type { Extension } from '../project/extensions'
import { importProjectFiles } from '../project/import-project-file'
import { withDefaults } from './config-defaults'
import { composeModules } from '../modules/compose'
import { installedModule, moduleFolder } from '../modules/source'
import { bundleProtobaseVersion } from '../version/project-version'
import { checkUserTables } from './user-tables-config'
import { sourceFiles } from './project-files'
import { configFileOf, readConfigFile, type ImportModules } from './read-config'

export type SourceConfigOptions = {
  command: ConfigCommand
  /** Extensions merged in before the project (`--extend`). */
  extensions?: Extension[]
  /** How the project's files load; default `importProjectFiles`. */
  importModules?: ImportModules
}

/**
 * The config of the project in `dir`: protobase.config.ts or protobase.config.json (or none), merged after the
 * extensions' configs, with the code each folder's conventions find. With modules, the resources and roles also load so their names and module requirements can be checked before work starts.
 */
export const loadSourceConfig = async (dir: string, { command, extensions = [], importModules = (files) => importProjectFiles(files, dir, undefined, { readOnly: true }) }: SourceConfigOptions) => {
  const configEnv = { command, env: process.env, root: dir }
  const extended = []
  for (const extension of extensions) {
    if (!extension.config) continue
    extended.push({ config: await readConfigFile(extension.config, configEnv, importModules), files: sourceFiles(extension.dir, importModules), label: path.basename(extension.dir) })
  }
  const file = configFileOf(dir)
  const own: ProtobaseConfig = file ? await readConfigFile(file, configEnv, importModules) : {}
  const sources = [...extended, { config: own, files: sourceFiles(dir, importModules), label: file ? path.basename(file) : 'config/index.ts' }]
  const version = sources.some(({ config }) => config.modules?.length) ? bundleProtobaseVersion(dir) : ''
  const merged = await composeModules(sources, (module) => sourceFiles(moduleFolder(module), importModules), version, (module) => installedModule(dir, module))
  if (merged.appModules?.length) {
    const { checkModuleSqlTables } = await import('../modules/migrations')
    await checkModuleSqlTables(merged.appModules)
  }
  return checkUserTables(withDefaults(merged, command, process.env))
}
