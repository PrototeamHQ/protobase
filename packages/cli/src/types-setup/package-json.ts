import { dependencyFields, isFrameworkPackage, type Manifest } from '../version/project-packages'
import { isSupplied, typesPackage } from './types-package'

/**
 * The package.json of an app typed by @protobase/types alone, in `range`: without the framework packages, those the
 * serve runtime supplies and their types, but for the packages in `untyped`, which the app's code imports without types
 * in @protobase/types, so it installs them itself.
 */
export const typesOnlyManifest = <T extends Manifest>(manifest: T, range: string, untyped: ReadonlySet<string>) => {
  const isNeeded = (name: string) => untyped.has(name.replace(/^@types\//, ''))
  const removed = new Set<string>()
  const kept = new Set<string>()
  const next: T = { ...manifest }
  for (const field of dependencyFields) {
    const listed = Object.entries(manifest[field] ?? {})
    const left = listed.filter(([name]) => {
      if (name === typesPackage) return field === 'devDependencies'
      if (!isFrameworkPackage(name) && !isSupplied(name)) return true
      if (!isFrameworkPackage(name) && isNeeded(name)) {
        kept.add(name)
        return true
      }
      removed.add(name)
      return false
    })
    if (left.length === listed.length) continue
    if (left.length > 0) next[field] = Object.fromEntries(left)
    else delete next[field]
  }
  const dev = next.devDependencies ?? {}
  const added = dev[typesPackage] !== range
  if (added) next.devDependencies = Object.fromEntries(Object.entries({ ...dev, [typesPackage]: range }).sort(([a], [b]) => (a < b ? -1 : 1)))
  return { manifest: next, removed: [...removed].sort(), kept: [...kept].sort(), added }
}
