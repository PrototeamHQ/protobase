import type { AppModule } from '@protobase/config'
import { moduleKey } from './manifest'

export const moduleLinkWarnings = (modules: readonly AppModule[] = []) => {
  const keys = new Set(modules.map(({ manifest }) => moduleKey(manifest)))
  const links = new Map<string, string>()
  for (const { manifest } of modules) {
    for (const { with: other, link, group } of manifest.links ?? []) {
      if (keys.has(other) && !keys.has(link)) {
        links.set(link, `${moduleKey(manifest)} and ${other} are enabled without ${link}; use ${group} to enable them together`)
      }
    }
  }
  return [...links.values()]
}
