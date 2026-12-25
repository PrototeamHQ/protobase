import { exec, execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import type { ModuleManifest } from '@protobase/config'
import { findPackageDirSync, packageName } from '../build/packages/package-dir'
import { importProjectFiles } from '../project/import-project-file'
import { manifestKey, moduleEntry, moduleId, moduleKey, packageSpecifier, readManifest } from './manifest'

const manifests = (value: unknown, from: string) => {
  const values = Array.isArray(value) ? value : [value]
  return values.map((entry) => readManifest(entry, from))
}

export const selectModule = <T>(entries: T[], target: string, key: (entry: T) => string) => {
  const matches = entries.filter((entry) => key(entry) === target || key(entry).split('/').at(-1) === target)
  if (matches.length !== 1) throw new Error(matches.length ? `"${target}" is ambiguous; use ${matches.map(key).join(' or ')}` : `No module "${target}"; choose from ${entries.map(key).join(', ') || 'the package or folder you want to add'}`)
  return matches[0]!
}

export const catalog = async (projectDir: string, target: string, remote = false) => {
  const pkg = packageName(target)
  const id = pkg && target.slice(pkg.length + 1)
  if (!pkg || !packageSpecifier.test(pkg) || (id && !moduleId.test(id)) || (target !== pkg && !id)) throw new Error(`Use a package name or package/module-id, or give a ./folder: ${target}`)
  const dir = findPackageDirSync(pkg, projectDir)
  let data: unknown
  if (dir) data = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'))[manifestKey]
  else if (remote) {
    const args = ['view', pkg, manifestKey, '--json']
    // Windows installs npm.cmd. The only variable argument has already passed packageSpecifier.
    const { stdout } = process.platform === 'win32'
      ? await promisify(exec)(`npm ${args.join(' ')}`, { cwd: projectDir })
      : await promisify(execFile)('npm', args, { cwd: projectDir })
    if (stdout.trim()) data = JSON.parse(stdout)
  } else throw new Error(`Install ${pkg} with your package manager, then run protobase module add ${target}`)
  if (data === undefined) throw new Error(`${pkg} publishes no ${manifestKey} metadata`)
  const entries = manifests(data, pkg)
  if (entries.some((entry) => entry.package !== pkg)) throw new Error(`${pkg} publishes module metadata for a different package`)
  return { entries: id ? [selectModule(entries, id, moduleKey)] : entries, specifier: pkg }
}

/** Metadata of packages already installed as direct dependencies of the app. */
export const installedCatalog = async (projectDir: string) => {
  const file = path.join(projectDir, 'package.json')
  const project = await readFile(file, 'utf8').then((text) => JSON.parse(text), (error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return {}
  }) as Record<string, Record<string, string> | undefined>
  const names = Object.keys({ ...project.dependencies, ...project.devDependencies, ...project.optionalDependencies })
  return (await Promise.all(names.filter((name) => packageSpecifier.test(name)).sort().map(async (name) => {
    const dir = findPackageDirSync(name, projectDir)
    if (!dir) return []
    const data = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'))[manifestKey]
    return data === undefined ? [] : manifests(data, name).filter((entry) => entry.package === name)
  }))).flat()
}

export const localManifest = async (projectDir: string, folder: string, exportName?: string): Promise<ModuleManifest> => {
  const file = path.resolve(projectDir, folder, moduleEntry)
  const [exports] = await importProjectFiles([file], projectDir, undefined, { readOnly: true })
  const constructors = Object.entries(exports!).filter(([name, value]) => (!exportName || exportName === name) && typeof value === 'function' && 'manifest' in value)
  if (constructors.length !== 1) throw new Error(`${file} must export one module constructor or select its export when writing package metadata`)
  const [name, constructor] = constructors[0]!
  const manifest = readManifest((constructor as { manifest: unknown }).manifest, file)
  if (manifest.export !== name) throw new Error(`${file} exports the constructor as "${name}". Its metadata names "${manifest.export}".`)
  return manifest
}
