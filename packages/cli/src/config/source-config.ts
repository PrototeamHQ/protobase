import { existsSync } from 'node:fs'
import path from 'node:path'
import type { ConfigCommand, ProtobaseConfig } from '@protobase/config'
import type { Extension } from '../project/extensions'
import { typesFile, writeProjectTypes } from '../project/project-types'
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
  /** Read an edited config for validation before replacing the file. */
  configText?: string
  /** Ejection can copy code and let the app author resolve missing or incompatible module dependencies. */
  allowUnmetDependencies?: boolean
  /** Check the config without writing the generated types. */
  readOnly?: boolean
  /** Reread project files even when Bun has already loaded them. */
  fresh?: boolean
  /** Read the app's resources and views from another folder, as doctor can request. */
  configDir?: string
}

/**
 * The config of the project in `dir`: protobase.config.ts or protobase.config.json (or none), merged after the
 * extensions' configs, with the code each folder's conventions find. With modules, the resources and roles also load so their names and module requirements can be checked before work starts.
 */
export const loadSourceConfig = async (dir: string, { command, extensions = [], importModules, readOnly = false, fresh = false, configDir, configText, allowUnmetDependencies }: SourceConfigOptions) => {
  const load = importModules ?? ((files) => importProjectFiles(files, dir, undefined, { readOnly: true, fresh }))
  const configEnv = { command, env: process.env, root: dir }
  const extended = []
  for (const extension of extensions) {
    if (!extension.config) continue
    extended.push({ config: await readConfigFile(extension.config, configEnv, load), files: sourceFiles(extension.dir, load), label: path.basename(extension.dir) })
  }
  const file = configText === undefined ? configFileOf(dir) : path.join(dir, 'protobase.config.ts')
  const loadOwn = configText === undefined || importModules ? load
    : (files: string[]) => importProjectFiles(files, dir, undefined, { readOnly: true, configText })
  const own: ProtobaseConfig = file ? await readConfigFile(file, configEnv, loadOwn, configText) : {}
  const sources = [...extended, { config: own, files: sourceFiles(dir, load, configDir), label: file ? path.basename(file) : 'config/index.ts' }]
  const version = sources.some(({ config }) => config.modules?.length) ? bundleProtobaseVersion(dir) : ''
  const merged = await composeModules(sources, (module) => sourceFiles(moduleFolder(module), load), version, (module) => installedModule(dir, module), { allowUnmetDependencies })
  if (merged.appModules?.length) {
    const { checkModuleSqlTables } = await import('../modules/migrations')
    await checkModuleSqlTables(merged.appModules)
  }
  const config = checkUserTables(withDefaults(merged, command, process.env))
  if (!readOnly && !importModules && file?.endsWith('.ts') && !existsSync(path.join(dir, typesFile))) {
    await writeProjectTypes(dir, config.appModules)
  }
  return config
}
