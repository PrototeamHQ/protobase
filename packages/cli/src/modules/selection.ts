import { isDeepStrictEqual } from 'node:util'
import type { AppModule, ProtobaseConfig } from '@protobase/config'
import { moduleKey, readManifest } from './manifest'

/** One module after flattening groups. */
export type Selection = { module: AppModule; places: string[] }

export const selectModules = (sources: readonly { label: string; config: ProtobaseConfig }[]) => {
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
  for (const { config, label } of sources) {
    config.modules?.forEach((value, i) => {
      const place = `${label} modules[${i}]`
      if (Array.isArray(value)) value.forEach((module, j) => include(module, `${place}[${j}]`))
      else include(value as AppModule, place)
    })
  }
  return [...selected.values()]
}
