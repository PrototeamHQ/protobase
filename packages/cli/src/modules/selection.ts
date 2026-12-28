import { isDeepStrictEqual } from 'node:util'
import type { AppModule, ModuleOptionIssue, ModuleSettings, ModuleSettingValue, ProtobaseConfig } from '@protobase/config'
import { unknownOptionKeys } from './option-schema'
import { moduleKey, readManifest } from './manifest'
import { resolveModuleSettings, type InstalledModuleSettings } from './settings'

export class ModuleOptionsError extends Error {
  constructor(readonly issues: Array<ModuleOptionIssue & { module: string }>) {
    super(`Module options are invalid:\n${issues.map(({ module, option, message }) =>
      `  ${module}, ${option ? `option "${option}"` : 'options'}: ${message}`).join('\n')}`)
  }
}

/** One module after flattening groups. */
export type Selection = { module: AppModule; places: string[]; settings: ModuleSettings; added: [string, ModuleSettingValue][] }

export const selectModules = (
  sources: readonly { label: string; config: ProtobaseConfig }[],
  { checkOptions = true, installed = {} }: { checkOptions?: boolean; installed?: InstalledModuleSettings } = {},
) => {
  const selected = new Map<string, Selection>()
  const include = (key: string, place: string, { module, settings, added }: ReturnType<typeof resolveModuleSettings>) => {
    const found = selected.get(key)
    if (found) {
      if (!isDeepStrictEqual(found.module.options, module.options)) throw new Error(`Module "${key}" has different options in ${found.places[0]} and ${place}; use the same options in both`)
      found.places.push(place)
      return
    }
    selected.set(key, { module, places: [place], settings, added })
  }
  const entries = sources.flatMap(({ config, label }) => config.modules?.flatMap((value, i) => {
    const place = `${label} modules[${i}]`
    return Array.isArray(value)
      ? value.map((module, j) => ({ module: module as AppModule, place: `${place}[${j}]` }))
      : [{ module: value as AppModule, place }]
  }) ?? [])
  const checked = entries.map(({ module, place }) => {
    const key = moduleKey(readManifest(module?.manifest, place))
    const resolved = resolveModuleSettings(module, installed[key])
    const value = resolved.module
    return { key, place, resolved, issues: value.validateOptions?.(unknownOptionKeys) ?? value.invalidOptions ?? [] }
  })
  const issues = checked.flatMap(({ key, issues }) => issues.map((issue) => ({ ...issue, module: key })))
  if (checkOptions && issues.length) throw new ModuleOptionsError(issues)
  for (const { key, place, resolved, issues } of checked) {
    include(key, place, issues.length ? { ...resolved, module: { ...resolved.module, invalidOptions: issues } } : resolved)
  }
  return [...selected.values()]
}
