import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { appConfigFiles, type AppSettings, type ModuleRequest } from '@protobase/cli/create'
import { parse, type ParseError } from 'jsonc-parser'
import { appPackage, tsconfig } from './app-package'
import manifest from '../package.json' with { type: 'json' }

export type { AppSettings, ModuleRequest }

export type NewApp = {
  name: string
  modules: readonly ModuleRequest[]
  settings?: AppSettings
  /** A standalone installation of this release's app dependencies plus any extra module packages. */
  packagesDir?: string
  /** Omit to receive just the files. */
  targetDir?: string
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

const dependencies = async (name: string, packagesDir?: string) => {
  const file = packagesDir ? path.join(packagesDir, 'bun.lock') : path.join(import.meta.dirname, '..', 'dist', 'app-lock.json')
  if (!packagesDir && !existsSync(file)) throw new Error('Missing release lockfile. Run node scripts/publish.mjs --pack from the repository root.')
  const errors: ParseError[] = []
  const lock = parse(await readFile(file, 'utf8'), errors, { allowTrailingComma: true })
  const root = lock?.workspaces?.['']
  const app = appPackage(manifest.version)
  // Registry resolutions have a package name and an exact version. Local paths, Git and
  // direct tarballs instead record the source after the package name, even for nested installs.
  const unpublished = Object.keys(lock?.packages ?? {}).filter((key) =>
    !/^(?:@[^/]+\/)?[^@/]+@\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(lock.packages[key][0]))
  if (unpublished.length) {
    throw new Error(`Non-registry dependencies: ${unpublished.join(', ')}. Publish them or install published versions before generating an app.`)
  }
  if (errors.length || !root || Object.keys(lock.workspaces).length !== 1
    || Object.keys(app.devDependencies).some((key) => !root.devDependencies?.[key])
    || lock.packages?.['@protobase/cli']?.[0] !== `@protobase/cli@${manifest.version}`) {
    throw new Error(`${file} must lock a standalone app at Protobase ${manifest.version}`)
  }
  root.name = name
  return {
    lock: json(lock),
    pkg: {
      ...app, ...root,
      ...(lock.overrides && { overrides: lock.overrides }),
      ...(lock.trustedDependencies && { trustedDependencies: lock.trustedDependencies }),
    },
  }
}

const write = async (target: string, files: Map<string, string>) => {
  if (existsSync(target) && (await readdir(target)).length) throw new Error(`${target} is not empty`)
  for (const [file, text] of files) {
    const destination = path.join(target, file)
    await mkdir(path.dirname(destination), { recursive: true })
    await writeFile(destination, text, { flag: 'wx' })
  }
}

/** Return a complete app by relative path. Check every module before touching the destination. */
export const generateApp = async ({ name, modules, settings, packagesDir, targetDir }: NewApp) => {
  const { lock, pkg } = await dependencies(name, packagesDir)
  const packages = new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }))
  const files = await appConfigFiles(modules, { name, ...settings }, packages, packagesDir)
  files.set('package.json', json(pkg))
  files.set('bun.lock', lock)
  files.set('tsconfig.json', json(tsconfig))
  files.set('bunfig.toml', '[run]\nbun = true\n')
  files.set('.gitignore', 'node_modules/\ndist/\n.env\n.protobase/\n')
  if (targetDir) await write(targetDir, files)
  return files
}
