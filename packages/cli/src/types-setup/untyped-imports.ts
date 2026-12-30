import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { ts } from 'ts-morph'
import { packageName } from '../build/packages/package-dir'
import { isFrameworkPackage } from '../version/project-packages'
import { isSupplied, isTyped } from './types-package'

const skipped = new Set(['node_modules', 'dist'])

const sourceFiles = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = await Promise.all(entries.map((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) return skipped.has(entry.name) || entry.name.startsWith('.') ? [] : sourceFiles(file)
    return /\.[cm]?[jt]sx?$/.test(entry.name) ? [file] : []
  }))
  return files.flat()
}

/**
 * What the project's code imports from a framework package, or one the serve runtime supplies, that @protobase/types
 * has no types for, such as `better-auth/crypto`: each import by its package.
 */
export const untypedImports = async (projectDir: string) => {
  const found = new Map<string, Set<string>>()
  for (const file of await sourceFiles(projectDir)) {
    for (const { fileName: id } of ts.preProcessFile(await readFile(file, 'utf8'), true, true).importedFiles) {
      const name = packageName(id)
      if (!name || isTyped(id) || !(isFrameworkPackage(name) || isSupplied(name))) continue
      found.set(name, (found.get(name) ?? new Set()).add(id))
    }
  }
  return new Map([...found].map(([name, ids]) => [name, [...ids].sort()]))
}
