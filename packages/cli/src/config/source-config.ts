import { existsSync } from 'node:fs'
import path from 'node:path'
import type { ConfigCommand } from '@protobase/config'
import type { Extension } from '../project/extensions'
import { typesFile, writeProjectTypes } from '../project/project-types'
import { importProjectFiles } from '../project/import-project-file'
import { withDefaults } from './config-defaults'
import { composeModules } from '../modules/compose'
import { selectModules } from '../modules/selection'
import { readModuleSettings } from '../modules/settings'
import { installedModule, moduleFolder } from '../modules/source'
import { bundleProtobaseVersion } from '../version/project-version'
import { checkUserTables } from './user-tables-config'
import { sourceFiles } from './project-files'
import { configFileOf, readConfigFile, type ImportModules } from './read-config'
import { collectConfigs } from './called-config'

export type SourceConfigOptions = {
  command: ConfigCommand
  /** A generator supplies an empty environment so a host's settings never become the app's. */
  env?: Record<string, string | undefined>
  /** Collect option problems while checking the other requirements of a proposed addition. */
  adding?: boolean
  /** Extensions merged in before the project (`--extend`). */
  extensions?: Extension[]
  /** How the project's files load; default `importProjectFiles`. */
  importModules?: ImportModules
  /** Read an edited config for validation before replacing the file. */
  configText?: string
  /** Ejection can copy code and let the app author resolve unmet module requirements. */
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
export const loadSourceConfig = async (dir: string, { command, env = process.env, adding, extensions = [], importModules, readOnly = false, fresh = false, configDir, configText, allowUnmetDependencies }: SourceConfigOptions) => {
  const load = importModules ?? ((files) => importProjectFiles(files, dir, undefined, { readOnly: true, fresh }))
  const configEnv = { command, env, root: dir }
  const file = configText === undefined ? configFileOf(dir) : path.join(dir, 'protobase.config.ts')
  const loadOwn = configText === undefined || importModules ? load
    : (files: string[]) => importProjectFiles(files, dir, undefined, { readOnly: true, configText })
  const inputs: { file?: string; label: string; folder: string; configDir?: string; text?: string }[] = [
    ...extensions.flatMap((extension) => extension.config ? [{
      file: extension.config, label: path.basename(extension.dir), folder: extension.dir,
    }] : []),
    { file, label: file ? path.basename(file) : 'config/index.ts', folder: dir, configDir, text: configText },
  ]
  const sources = await collectConfigs(inputs, async ({ file, label, folder, configDir, text }) => ({
    config: file ? await readConfigFile(file, configEnv, text === undefined ? load : loadOwn, text) : {},
    files: sourceFiles(folder, load, configDir),
    label,
  }))
  const hasModules = sources.some(({ config }) => config.modules?.length)
  const version = hasModules ? bundleProtobaseVersion(dir) : ''
  const installed = hasModules ? await readModuleSettings(dir) : {}
  const selections = selectModules(sources, { installed, checkOptions: !adding })
  const merged = await composeModules(sources, (module) => sourceFiles(moduleFolder(module), load), version, (module) => installedModule(dir, module), { command, env, allowUnmetDependencies, selections })
  if (merged.appModules?.length) {
    const { checkModuleSqlTables } = await import('../modules/migrations')
    await checkModuleSqlTables(merged.appModules)
  }
  const config = checkUserTables(withDefaults(merged, command, env))
  if (!readOnly && !importModules && file?.endsWith('.ts') && !existsSync(path.join(dir, typesFile))) {
    await writeProjectTypes(dir, config.appModules)
  }
  return config
}
