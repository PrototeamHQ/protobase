import preset from '../../../types/tsconfig.json' with { type: 'json' }
import { packageName } from '../build/packages/package-dir'
import { hostModuleIds, installedHostModuleIds } from '../serve/host-module-ids'

/**
 * The package with every type of an app's imports, and its tsconfig.json, which an app's own extends: read from the
 * package and inlined into the CLI's build, so the CLI knows what the release of its own version types.
 */
export const typesPackage = '@protobase/types'
export const typesPreset = { id: `${typesPackage}/tsconfig.json`, ...preset }

const supplied = new Set(hostModuleIds.map((id) => packageName(id)!))

// Whether the serve runtime supplies `name`, or `name` is the types of a package it supplies or of Node.
const isSupplied = (name: string) => {
  if (!name.startsWith('@types/')) return supplied.has(name)
  const typed = name.slice('@types/'.length)
  return supplied.has(typed) || typesPreset.compilerOptions.types.includes(typed)
}

/** The supplied packages that only the images install, such as sharp, so an app served elsewhere adds them there. */
export const imagePackages: readonly string[] = installedHostModuleIds

export const isProtobase = (name: string) => name.startsWith('@protobase/')

/** Whether an app typed by @protobase/types alone leaves `name` to where it is built: every other @protobase package, and what the serve runtime supplies. */
export const isReplaced = (name: string) => name !== typesPackage && (isProtobase(name) || isSupplied(name))

/** Whether @protobase/types types an import of `id`, such as `kysely/helpers/postgres`. */
export const isTyped = (id: string) => id in typesPreset.compilerOptions.paths
