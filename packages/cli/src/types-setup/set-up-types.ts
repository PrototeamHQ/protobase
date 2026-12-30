import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { runChild } from '../mobile/child-process'
import { protobaseVersion } from '../version/version'
import { typesOnlyManifest } from './package-json'
import { typesTsconfig } from './tsconfig'
import { imagePackages, isProtobase, typesPackage, typesPreset } from './types-package'
import { untypedImports } from './untyped-imports'

const readIfThere = async (file: string) => (existsSync(file) ? readFile(file, 'utf8') : undefined)

// A workspace's lockfile is in the folder of its root.
const usesBun = (dir: string): boolean =>
  ['bun.lock', 'bun.lockb'].some((name) => existsSync(path.join(dir, name))) || (path.dirname(dir) !== dir && usesBun(path.dirname(dir)))

/**
 * Moves the project in `projectDir` onto @protobase/types: package.json, tsconfig.json and, by an install, bun.lock.
 * Reports each change, and what the project's code or tsconfig.json needs a look at; done again, it changes nothing.
 */
export const setUpTypes = async (projectDir: string, out: (text: string) => void) => {
  const packageFile = path.join(projectDir, 'package.json')
  const tsconfigFile = path.join(projectDir, 'tsconfig.json')
  const [packageText, tsconfigText, untyped] = await Promise.all([readIfThere(packageFile), readIfThere(tsconfigFile), untypedImports(projectDir)])
  const range = `^${protobaseVersion}`
  const app = typesOnlyManifest(packageText === undefined ? { private: true } : JSON.parse(packageText), range, new Set(untyped.keys()))
  const tsconfig = typesTsconfig(tsconfigFile, tsconfigText)

  if (app.added || app.removed.length > 0) {
    await writeFile(packageFile, `${JSON.stringify(app.manifest, null, 2)}\n`)
    if (app.removed.length > 0) out(`package.json: removed ${app.removed.join(', ')}\n`)
    for (const name of app.removed.filter((name) => imagePackages.includes(name))) {
      out(`package.json: the Protobase images install ${name}; an app with image variants or placeholders, or that imports ${name}, needs its own to run anywhere else: install it in a folder above the app or put it back with \`bun add ${name}\`\n`)
    }
    if (app.added) out(`package.json: ${typesPackage} ${range} in devDependencies\n`)
    for (const name of app.kept) {
      const ids = untyped.get(name.replace(/^@types\//, ''))!
      out(`package.json: kept ${name}, as the project imports ${ids.join(', ')}, which ${typesPackage} does not type\n`)
    }
  }
  if (tsconfig.text !== tsconfigText) {
    await writeFile(tsconfigFile, tsconfig.text)
    out(`tsconfig.json: extends ${typesPreset.id}${tsconfig.kept.length > 0 ? `; kept the project's own ${tsconfig.kept.join(', ')}` : ''}\n`)
    if (tsconfig.kept.includes('compilerOptions.paths')) {
      out(`tsconfig.json: its paths replace those of ${typesPackage}, which its types come from: name the project's folders in the imports of package.json instead\n`)
    }
  }
  for (const [name, ids] of untyped) {
    if (isProtobase(name)) out(`${typesPackage} has no types for ${ids.join(', ')}, which the project imports\n`)
  }

  if (!usesBun(projectDir)) {
    out(`no bun.lock: install the project's dependencies with its package manager to get ${typesPackage}\n`)
    return
  }
  await runChild('bun', ['install'], { cwd: projectDir, env: process.env as Record<string, string> })
}
