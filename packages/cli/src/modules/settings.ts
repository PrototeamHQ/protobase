import { isDeepStrictEqual } from 'node:util'
import type { AppModule, ModuleOptionIssue, ModuleSettings, ModuleSettingValue } from '@protobase/config'
import { existingDefaultError } from '@protobase/config/internal'
import { readSnapshot } from '../migration/snapshot/snapshot-file'
import { moduleKey } from './manifest'

export type InstalledModuleSettings = Readonly<Record<string, ModuleSettings>>

type SettingChange = { kind: 'added' | 'replaced' | 'removed'; option: string; value: ModuleSettingValue }

export type ModuleSettingsResolution = {
  module: AppModule
  settings: ModuleSettings
  changes: SettingChange[]
  explicitOptions: Set<string>
  settingIssues?: ModuleOptionIssue[]
}

export const readModuleSettings = async (projectDir: string): Promise<InstalledModuleSettings> => {
  const snapshot = await readSnapshot(projectDir)
  return Object.fromEntries(Object.entries(snapshot?.decisions.appModules ?? {}).map(([key, { settings }]) => [key, settings]))
}

export const resolveModuleSettings = (module: AppModule, installed: ModuleSettings | undefined, { checkOptions = true } = {}): ModuleSettingsResolution => {
  const key = moduleKey(module.manifest)
  const defaults = module.manifest.keptOptions ?? {}
  const explicit = new Map(Object.entries(module.configuredOptions ?? {}).filter(([, value]) => value !== undefined))
  const next = new Map(Object.entries(installed ?? {}))
  const changes: SettingChange[] = []
  const settingIssues = new Map<string, string>()
  const reject = (option: string, message: string) => {
    if (checkOptions) throw new Error(message)
    settingIssues.set(option, message)
  }
  for (const [option, value] of next) {
    if (!Object.hasOwn(defaults, option)) {
      next.delete(option)
      changes.push({ kind: 'removed', option, value })
      continue
    }
    const validate = module.recordedOptionIssue
    const problem = validate?.(option, value)
    if (!problem) continue
    const replacement: unknown = explicit.get(option)
    if (validate && explicit.has(option) && !validate(option, replacement)) {
      const chosen = structuredClone(replacement as ModuleSettingValue)
      next.set(option, chosen)
      changes.push({ kind: 'replaced', option, value: chosen })
      continue
    }
    reject(option, `Module ${key} has recorded ${option} = ${JSON.stringify(value)}, which this version cannot use. ${problem} Set "${option}" in the module's constructor options in protobase.config.ts, then run protobase migration. To keep the old behavior, eject the module before upgrading.`)
  }
  for (const [option, values] of Object.entries(defaults)) {
    if (next.has(option)) continue
    const value = installed === undefined ? values.default : values.existingDefault
    if (value === undefined) {
      reject(option, existingDefaultError(key, option))
      continue
    }
    next.set(option, value)
    changes.push({ kind: 'added', option, value })
  }
  const settings = Object.fromEntries(next)
  const defaultsToUse = settingIssues.size ? Object.fromEntries([...next].filter(([option]) => !settingIssues.has(option))) : settings
  return {
    settings, changes, explicitOptions: new Set(explicit.keys()), module: module.resolveOptions?.(defaultsToUse) ?? module,
    ...(settingIssues.size && { settingIssues: [...settingIssues].map(([option, message]) => ({ option, message })) }),
  }
}

export const requireRecordedSettings = (selections: readonly ModuleSettingsResolution[] = []) => {
  const pending = selections.flatMap(({ module, changes }) => changes.map(({ option }) => `${moduleKey(module.manifest)}.${option}`))
  if (pending.length) throw new Error(`Module settings need a migration: ${pending.join(', ')}. Run protobase migration and commit protobase.snapshot.json.`)
}

export const settingsSummary = (selections: readonly ModuleSettingsResolution[]) => selections.flatMap(({ module, settings, changes, explicitOptions }) => {
  const key = moduleKey(module.manifest)
  return [
    ...changes.map(({ kind, option, value }) => {
      if (kind === 'removed') return `Removed recorded option "${option}" from ${key}.`
      if (kind === 'replaced') return `Replaced retired ${key} option "${option}" with ${JSON.stringify(value)} from the app config.`
      return `Recorded ${key} option "${option}" as ${JSON.stringify(value)}.`
    }),
    ...Object.entries(settings).flatMap(([option, value]) => {
      const current = module.manifest.keptOptions?.[option]?.default
      return explicitOptions.has(option) || isDeepStrictEqual(current, value) ? [] : [
        `${key} option "${option}" has recorded default ${JSON.stringify(value)}. To use the current default, set "${option}" to ${JSON.stringify(current)} in the module's constructor options in protobase.config.ts.`,
      ]
    }),
  ]
})
