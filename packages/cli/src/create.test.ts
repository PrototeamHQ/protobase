import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { appConfigFiles } from './create'
import { addModules } from './modules/edit-config'
import { moduleErrorDetails } from './modules/error-details'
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
  const [failure, command] = await Promise.all([
    appConfigFiles(targets.map((target) => ({ target })), {}, new Set([invalid, linked]), dir).catch((error: Error) => error),
    addModules(dir, targets).catch((error: Error) => error),
  ])
  if (!(failure instanceof Error) || !(command instanceof Error)) throw new Error('Accepted an invalid selection')
  expect(moduleErrorDetails(command)).toEqual(moduleErrorDetails(failure))
  expect(moduleErrorDetails(failure)).toMatchObject({
    code: 'module_addition',
    issues: [
      { kind: 'target', module: 'fixture-absent' },
      { kind: 'option', module: 'fixture-invalid/invalid', option: 'label' },
      { kind: 'module', module: 'fixture-linked/linked', dependency: 'fixture-base/base' },
      { kind: 'app_setting', module: 'fixture-linked/linked', path: 'notifications' },
    ],
  })
  const error = failure.message
  expect(error).toContain('Install fixture-absent')
  expect(error).toContain('option "label": Required')
  expect(error).toContain('needs fixture-base/base')
  expect(error).toContain('needs notifications')
  expect(command.message).toBe(error)
  expect(await readdir(dir)).not.toContain(configName)
  expect(await readdir(dir)).not.toContain('config')
  expect(await readdir(dir)).not.toContain(snapshotFile)
})
