import type { AppModule, ConfigCommand, ProtobaseConfig } from '@protobase/config'
import { configExports } from '@protobase/server/config-exports'
import { moduleConfigs } from '../config/called-config'
import { withDefaults } from '../config/config-defaults'
import { checkUnique, mergeConfig, type ConfigSource } from '../config/merge-config'
import { projectResources, projectRoles } from '../config/project-parts'
import { moduleKey, moduleLabel } from './manifest'
import { appConventionError, appConventionFiles, moduleConventionFiles } from './module-conventions'
import { orderModules } from './requirements'
import { selectModules, type Selection } from './selection'

const contributionSettings = new Map<string, true | ReadonlySet<string>>([
  ['jobs', true],
  ['writeHooks', true],
  ['files', new Set(['types'])],
])

const moduleContributions = ({ config, files, label }: ConfigSource): ConfigSource => {
  const all: Array<[string, unknown]> = []
  const settings: string[] = []
  for (const [key, value] of Object.entries(config)) {
    const allowed = contributionSettings.get(key)
    if (allowed === true) all.push([key, value])
    else if (allowed && value && typeof value === 'object' && !Array.isArray(value)) {
      const entries = Object.entries(value)
      all.push([key, Object.fromEntries(entries)])
      for (const [child] of entries) if (!allowed.has(child)) settings.push(`${key}.${child}`)
    } else settings.push(key)
  }
  const appFiles = appConventionFiles(files.conventions?.() ?? [])
  if (!(settings.length || appFiles.length)) return { config: Object.fromEntries(all), files: moduleConventionFiles(files, label), label }
  const move = [
    ...(settings.length ? [`put ${settings.join(' and ')} in the app's protobase.config.ts`] : []),
    ...(appFiles.length ? [`put ${appFiles.join(', ')} in the app`] : []),
  ]
  throw appConventionError(label, move)
}

export const moduleFiles = (module: AppModule, files: ConfigSource['files']) => {
  const conventional = files.resources
  let loaded: ReturnType<NonNullable<typeof conventional>> | undefined
  return {
    ...files,
    ...(conventional || module.resources ? {
      resources: () => loaded ??= (async () => ({ ...await conventional?.(), ...await module.resources?.() }))(),
    } : {}),
  }
}

const resolvedAppSettings = (sources: ConfigSource[], command: ConfigCommand, env: Record<string, string | undefined>): ProtobaseConfig => {
  const app = mergeConfig(...sources)
  const { jobs, writeHooks, auth, ...settings } = withDefaults(app, command, env)
  return {
    ...settings,
    auth: auth ?? app.auth,
    jobs: Object.fromEntries(Object.entries(jobs).map(([name, { declaration }]) => [name, declaration])),
    writeHooks: writeHooks.map(({ name }) => name),
  }
}

/** Merge modules ahead of the app, with dependency order for their contributions. */
export const composeModules = async (
  sources: ConfigSource[], filesOf: (module: AppModule) => ConfigSource['files'], version: string, releaseOf: (module: AppModule) => string | undefined,
  { command = 'tool', env = process.env, allowUnmetDependencies = false, selections = selectModules(sources) }: {
    command?: ConfigCommand; env?: Record<string, string | undefined>; allowUnmetDependencies?: boolean; selections?: Selection[]
  } = {},
) => {
  const modules = selections.map(({ module }) => module)
  if (modules.length === 0) return mergeConfig(...sources)
  const configs = moduleConfigs(modules, env)
  const discovered = modules.map((module, index) => ({
    ...moduleContributions({ config: configs[index]!, label: moduleLabel(module), files: moduleFiles(module, filesOf(module)) }), module,
  }))
  const all = [...discovered, ...sources]
  const models = (await Promise.all(all.map(async (source) => {
    const exports = await source.files.resources?.()
    const owner = source.module ? moduleKey(source.module.manifest) : ''
    return exports ? [...new Set(configExports(exports).resources)].map((resource) => ({ resource, model: resource.toModel(), label: source.label, owner })) : []
  }))).flat()
  const ordered = orderModules(modules, version, new Map(models.map(({ model, owner }) => [model.name, owner])), releaseOf, {
    allowUnmetDependencies,
    appSettings: () => resolvedAppSettings(sources, command, env),
  })
  checkUnique('The resource', models.map(({ model, label, resource }) => ({ name: model.name, value: resource, label })))
  checkUnique('The table', models.filter(({ owner }) => owner).map(({ model, label }) => ({
    name: `${model.table.schema ?? 'public'}.${model.table.name}`, value: model, label,
  })), { acrossSources: true })
  checkUnique('The function', all.flatMap(({ files, label }) => Object.entries(files.functions).map(([name, value]) => ({ name, value, label }))))
  const byModule = new Map(discovered.map((source) => [source.module, source]))
  const merged = mergeConfig(...ordered.map((module) => byModule.get(module)!), ...sources)
  merged.appModules = ordered
  merged.moduleSelections = selections
  await Promise.all([projectResources(merged, { allowUnmetDependencies }), projectRoles(merged)])
  return merged
}
