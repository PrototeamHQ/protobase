import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { appConfigFiles } from './create'
import { addModules } from './modules/edit-config'
import { configName } from './modules/command-config'
import { snapshotFile } from './migration/snapshot/snapshot-file'

const dirs: string[] = []
afterEach(() => Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))))

const project = async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-create-'))
  dirs.push(dir)
  return dir
}

const install = async (dir: string, id: string, setup = '{}', requirements: object[] = []) => {
  const manifest = { package: `fixture-${id}`, id, export: id, version: '1.0.0', protobase: '*', options: {}, requirements }
  const folder = path.join(dir, 'node_modules', manifest.package)
  await mkdir(folder, { recursive: true })
  await writeFile(path.join(folder, 'package.json'), JSON.stringify({
    name: manifest.package, version: manifest.version, type: 'module', exports: './module.ts', protobaseModule: manifest,
  }))
  await writeFile(path.join(folder, 'module.ts'), `
    const manifest = ${JSON.stringify(manifest)}
    export const ${id} = (options = {}) => ({ entry: import.meta.url, options, manifest, ...${setup} })
  `)
  return manifest.package
}

it('reports missing packages, options, dependencies and settings together in both paths', async () => {
  const dir = await project()
  const invalid = await install(dir, 'invalid', "{ invalidOptions: [{ option: 'label', message: 'Required' }] }")
  const linked = await install(dir, 'linked', "{ appSettings: [{ path: 'notifications', reason: 'Notify' }] }",
    [{ module: 'base', package: 'fixture-base', range: '*', reason: 'needs base' }])
  const targets = ['fixture-absent', invalid, linked]
  const error = await appConfigFiles(targets.map((target) => ({ target })), {}, new Set([invalid, linked]), dir).catch((error: Error) => error.message)
  expect(error).toContain('Install fixture-absent')
  expect(error).toContain('option "label": Required')
  expect(error).toContain('needs fixture-base/base')
  expect(error).toContain('needs notifications')
  await expect(addModules(dir, targets)).rejects.toThrow(error as string)
  expect(await readdir(dir)).not.toContain(configName)
  expect(await readdir(dir)).not.toContain('config')
  expect(await readdir(dir)).not.toContain(snapshotFile)
})
