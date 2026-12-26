import { isDeepStrictEqual } from 'node:util'
import type { AppModule, ModuleOptionIssue, ProtobaseConfig } from '@protobase/config'
import { unknownOptionKeys } from './option-schema'
import { moduleKey, readManifest } from './manifest'

export class ModuleOptionsError extends Error {
  constructor(readonly issues: Array<ModuleOptionIssue & { module: string }>) {
    super(`Module options are invalid:\n${issues.map(({ module, option, message }) =>
      `  ${module}, ${option ? `option "${option}"` : 'options'}: ${message}`).join('\n')}`)
  }
}

/** One module after flattening groups. */
export type Selection = { module: AppModule; places: string[] }

export const selectModules = (
  sources: readonly { label: string; config: ProtobaseConfig }[], { checkOptions = true } = {},
) => {
  const selected = new Map<string, Selection>()
  const include = (module: AppModule, place: string) => {
    const manifest = readManifest(module?.manifest, place)
    const key = moduleKey(manifest)
    const found = selected.get(key)
    if (found) {
      if (!isDeepStrictEqual(found.module.options, module.options)) throw new Error(`Module "${key}" has different options in ${found.places[0]} and ${place}; use the same options in both`)
      found.places.push(place)
      return
    }
    selected.set(key, { module, places: [place] })
  }
  const entries = sources.flatMap(({ config, label }) => config.modules?.flatMap((value, i) => {
    const place = `${label} modules[${i}]`
    return Array.isArray(value)
      ? value.map((module, j) => ({ module: module as AppModule, place: `${place}[${j}]` }))
      : [{ module: value as AppModule, place }]
  }) ?? [])
  const checked = entries.map(({ module, place }) => ({
    module, place, issues: module?.validateOptions?.(unknownOptionKeys) ?? module?.invalidOptions ?? [],
  }))
  const issues = checked.flatMap(({ module, issues }) => issues.map((issue) => ({ ...issue, module: moduleKey(module.manifest) })))
  if (checkOptions && issues.length) throw new ModuleOptionsError(issues)
  for (const { module, place, issues } of checked) include(issues.length ? { ...module, invalidOptions: issues } : module, place)
  return [...selected.values()]
}
