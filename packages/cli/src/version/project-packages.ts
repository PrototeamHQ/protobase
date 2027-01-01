import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Whose framework packages dev, build and scripts use: `bundled`, the CLI's own, when the project's package.json lists
 * them in devDependencies or not at all, or there is no package.json; `locked`, the project's installed copies, when it
 * lists them in dependencies.
 */
export type ProtobaseMode = 'bundled' | 'locked'

export type ProjectPackages = {
  mode: ProtobaseMode
  /** The version specifier every listed framework package carries. Undefined when none is listed. */
  specifier?: string
}

/** The fields of a package.json that list packages. */
export const dependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const

export type Manifest = Partial<Record<(typeof dependencyFields)[number], Record<string, string>>>

type Listed = { field: (typeof dependencyFields)[number]; name: string; specifier: string }

/**
 * Whether `name` is a package of the framework, all of which a project lists at one version. The modules package is
 * bundled as the app's own code and the types package holds no code, so listing either at any version neither locks the
 * framework nor has to match it.
 */
export const isFrameworkPackage = (name: string) => name.startsWith('@protobase/') && name !== '@protobase/modules' && name !== '@protobase/types'

/** The framework packages listed in the project's package.json, with their fields and specifiers. */
export const listedPackages = (projectDir: string): Listed[] => {
  const file = path.join(projectDir, 'package.json')
  if (!existsSync(file)) return []
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as Manifest
  return dependencyFields.flatMap((field) => Object.entries(manifest[field] ?? {})
    .filter(([name]) => isFrameworkPackage(name))
    .map(([name, specifier]) => ({ field, name, specifier })))
}

/** Locked when any framework package is listed in dependencies, otherwise bundled. */
export const modeOf = (listed: Listed[]): ProtobaseMode => (listed.some((entry) => entry.field === 'dependencies') ? 'locked' : 'bundled')

/**
 * The project's mode and Protobase version specifier, from the package.json in `projectDir`. Every framework package
 * it lists must carry the same specifier: they are released together and pass values to each other.
 */
export const projectPackages = (projectDir: string): ProjectPackages => {
  const listed = listedPackages(projectDir)
  const [first] = listed
  if (!first) return { mode: 'bundled' }
  const other = listed.find((entry) => entry.specifier !== first.specifier)
  if (other) throw new Error(`${path.join(projectDir, 'package.json')} lists ${first.name} at ${first.specifier} and ${other.name} at ${other.specifier}; list every Protobase framework package at the same version`)
  return { mode: modeOf(listed), specifier: first.specifier }
}
