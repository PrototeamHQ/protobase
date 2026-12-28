import { isDeepStrictEqual } from 'node:util'
import type { AppModule, ModuleSettings, ModuleSettingValue } from '@protobase/config'
import { existingDefaultError } from '@protobase/config/internal'
import { readSnapshot } from '../migration/snapshot/snapshot-file'
import { moduleKey } from './manifest'
import type { Selection } from './selection'

export type InstalledModuleSettings = Readonly<Record<string, ModuleSettings>>

export const readModuleSettings = async (projectDir: string): Promise<InstalledModuleSettings> => {
  const snapshot = await readSnapshot(projectDir)
  return Object.fromEntries(Object.entries(snapshot?.decisions.appModules ?? {}).map(([key, { settings }]) => [key, settings]))
}

export const resolveModuleSettings = (module: AppModule, installed: ModuleSettings | undefined) => {
  const key = moduleKey(module.manifest)
  const defaults = module.manifest.keptOptions ?? {}
  for (const [option, value] of Object.entries(installed ?? {})) {
    const problem = Object.hasOwn(defaults, option)
      ? module.recordedOptionIssue?.(option, value)
      : 'This option is no longer kept by the module.'
    if (problem) {
      throw new Error(`Module ${key} has recorded ${option} = ${JSON.stringify(value)}, which this version cannot use. ${problem} To keep the old behavior, eject the module before upgrading.`)
    }
  }
  const added: [string, ModuleSettingValue][] = []
  for (const [option, values] of Object.entries(defaults)) {
    if (installed && Object.hasOwn(installed, option)) continue
    const value = installed === undefined ? values.default : values.existingDefault
    if (value === undefined) throw new Error(existingDefaultError(key, option))
    added.push([option, value])
  }
  const settings = { ...installed, ...Object.fromEntries(added) }
  return { settings, added, module: module.resolveOptions?.(settings) ?? module }
}

export const requireRecordedSettings = (selections: readonly Selection[] = []) => {
  const pending = selections.flatMap(({ module, added }) => added.map(([option]) => `${moduleKey(module.manifest)}.${option}`))
  if (pending.length) throw new Error(`Module settings have not been recorded: ${pending.join(', ')}. Run protobase migration and commit protobase.snapshot.json.`)
}

export const settingsSummary = (selections: readonly Selection[]) => selections.flatMap(({ module, settings, added }) => {
  const key = moduleKey(module.manifest)
  return [
    ...added.map(([option, value]) => `Recorded ${key} option "${option}" as ${JSON.stringify(value)}.`),
    ...Object.entries(settings).flatMap(([option, value]) => {
      const current = module.manifest.keptOptions?.[option]?.default
      return isDeepStrictEqual(current, value) ? [] : [
        `${key} option "${option}" has recorded default ${JSON.stringify(value)}. To use the current default, set "${option}" to ${JSON.stringify(current)} in the module's constructor options in protobase.config.ts.`,
      ]
    }),
  ]
})
