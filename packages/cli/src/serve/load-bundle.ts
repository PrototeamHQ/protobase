import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ConfigCommand, ConfigInput, ModuleSettings } from '@protobase/config'
import { AppError } from '@protobase/server/internal/config'
import { bundleBasePath, bundleConfigFile } from '../bundle/manifest'
import { withDefaults } from '../config/config-defaults'
import { type MergedConfig } from '../config/merge-config'
import { checkUserTables } from '../config/user-tables-config'
import type { ProjectFiles } from '../config/project-files'
import type { ConventionFile } from '../config/convention-modules'
import { calledConfig, collectConfigs } from '../config/called-config'
import { composeModules } from '../modules/compose'
import { selectModules } from '../modules/selection'
import { requireRecordedSettings } from '../modules/settings'
import { checkBundledModuleSql, type ModuleSql } from '../modules/module-sql'
import { moduleKey } from '../modules/manifest'
import { protobaseVersion } from '../version/version'
import { checkBundleManifest } from './bundle-manifest'

type Module = Record<string, unknown>

/** The code of a folder's conventions as a bundle carries it: references to its own modules (see `bundleEntryCode`). */
export type BundleFiles = { resources?: () => Promise<Module>; functions: Record<string, () => Promise<Module>>; modules: Record<string, () => Promise<Module>> }

type BundledConfig = { config: ConfigInput; label: string; files: BundleFiles }

/** What the config module of a bundle from `protobase build` exports. */
export type BundleModule = { own: BundledConfig; extensions: BundledConfig[]; packages: Record<string, () => Promise<Module>>; appModules?: Record<string, { files: BundleFiles; release?: string; sql: ModuleSql[]; settings: ModuleSettings }> }

/** Checks a bundle's config module: one `protobase build` wrote. */
export const bundleModule = (module: Record<string, unknown>, file: string): BundleModule => {
  if (typeof module.own !== 'object' || module.own === null || !Array.isArray(module.extensions) || typeof module.packages !== 'object') {
    throw new AppError(`${file} is not a config module of \`protobase build\`; build the project again`)
  }
  return module as unknown as BundleModule
}

// Whether the package a specifier names is installed where the server runs: one that is, but misses a dependency of its
// own, fails to load in its own words
const installed = (name: string) => {
  try {
    import.meta.resolve(name)
    return true
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== 'ERR_MODULE_NOT_FOUND') throw error
    return false
  }
}

const projectFiles = ({ resources, functions, modules }: BundleFiles, packages: BundleModule['packages']): ProjectFiles => ({
  ...(resources && { resources }),
  functions,
  module: (file) => modules[file],
  folder: (folder) => (Object.keys(modules) as ConventionFile[]).filter((file) => file.startsWith(`${folder}/`) && !file.slice(folder.length + 1).includes('/')).sort(),
  conventions: () => Object.keys(modules).sort(),
  // A package the bundle carries, or else one installed where the server runs, such as a server plugin a host names in
  // PROTOBASE_SERVER_PLUGINS for every app it serves
  package: async (name) => {
    const load = packages[name]
    if (load) return load()
    if (!installed(name)) throw new AppError(`Neither the bundle nor this server carries ${name}: name it in the config and build again, or install it where the server runs; a server plugin may give its absolute path instead`)
    return import(/* @vite-ignore */ name)
  },
})

/**
 * The config a bundle carries, read again where it serves, with the environment there, merged after the extensions'
 * configs, with the code its conventions found when it was built.
 */
export const bundledConfig = async (bundle: BundleModule, command: ConfigCommand, root: string): Promise<MergedConfig> => {
  const configEnv = { command, env: process.env, root }
  const sources = await collectConfigs([...bundle.extensions, bundle.own], async ({ config, label, files }) => ({
    config: await calledConfig(config, configEnv, label), files: projectFiles(files, bundle.packages), label,
  }))
  const appModules = bundle.appModules ?? {}
  const release = (module: import('@protobase/config').AppModule) => appModules[moduleKey(module.manifest)]?.release
  const installed = Object.fromEntries(Object.entries(appModules).map(([key, { settings }]) => [key, settings]))
  const selections = selectModules(sources, { installed })
  const selected = selections.map(({ module }) => module)
  if (selected.length !== Object.keys(appModules).length || selected.some(({ manifest }) => !Object.hasOwn(appModules, moduleKey(manifest)))) {
    throw new AppError('The module selection differs from the built bundle; use the same selection for every command and build again')
  }
  requireRecordedSettings(selections)
  for (const module of selected) checkBundledModuleSql(module, appModules[moduleKey(module.manifest)]!.sql)
  const merged = await composeModules(sources, (module) => projectFiles(appModules[moduleKey(module.manifest)]!.files, bundle.packages), protobaseVersion,
    release, { command, selections })
  const config = checkUserTables(withDefaults(merged, command, process.env))
  const basePath = config.apiPath
  if (basePath !== undefined && basePath !== bundleBasePath) {
    throw new AppError(`apiPath is ${JSON.stringify(basePath)}; a bundle's UI and manifest expect the API at ${bundleBasePath}, so remove it (see https://docs.protobase.net/reference/cli/#the-manifest)`)
  }
  return { ...config, root }
}

/** The config of the bundle's config module `file`, read again for `command` with the environment of this process. */
export const loadBundle = async (file: string, command: ConfigCommand = 'serve'): Promise<MergedConfig> =>
  bundledConfig(bundleModule(await import(pathToFileURL(path.resolve(file)).href), file), command, path.dirname(path.resolve(file)))

/** Load the runtime config from a bundle folder or its config module. */
export const loadRuntimeBundle = async (bundle: string) => {
  const file = await bundleConfigFile(bundle)
  checkBundleManifest(file)
  return loadBundle(file)
}
