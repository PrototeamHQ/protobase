import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { readSelection } from './command-config'
import { addModules, editModule } from './edit-config'

const projects: string[] = []
afterEach(() => Promise.all(projects.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))))

const project = async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-module-edit-'))
  projects.push(dir)
  return dir
}

const fixture = { id: 'notes', package: '@example/fixture-notes', export: 'notes', version: '1.0.0', protobase: '*', options: {} }
const source = `
const manifest = ${JSON.stringify(fixture)}
export const notes = Object.assign(
  ({ label = 'Notes' } = {}) => ({ entry: import.meta.url, manifest, options: { label } }),
  { manifest },
)
export const saved = () => notes({ label: 'Saved' })
export const group = ({ notes: enabled } = {}) => enabled
  ? [notes(), { ...notes(), manifest: { ...manifest, id: 'links' } }]
  : []
`

const writeModule = async (dir: string, folder: string, sourceText = source) => {
  const moduleDir = path.join(dir, folder)
  await mkdir(moduleDir, { recursive: true })
  await writeFile(path.join(moduleDir, 'module.ts'), sourceText)
  return moduleDir
}

const writeConfig = async (dir: string, imports: string, selection: string, specifier = './feature/module') => {
  const file = path.join(dir, 'protobase.config.ts')
  const text = `import { defineConfig } from '@protobase/config'
import { ${imports} } from '${specifier}'
export default defineConfig({ modules: [${selection}] })
`
  await writeFile(file, text)
  return { file, text }
}

it('reports every requested package that is missing before editing a config', async () => {
  const dir = await project()
  await expect(addModules(dir, ['@example/fixture-notes/notes', '@example/fixture-lists/lists']))
    .rejects.toThrow(
      'Cannot add modules:\n'
      + '  Install @example/fixture-notes with your package manager, then run protobase module add @example/fixture-notes/notes\n'
      + '  Install @example/fixture-lists with your package manager, then run protobase module add @example/fixture-lists/lists',
    )
  expect(await readdir(dir)).toEqual([])
})

it('adds a local module from a dot directory to a new config', async () => {
  const dir = await project()
  await writeModule(dir, '.modules/feature')
  await expect(addModules(dir, ['./.modules/feature'])).resolves.toMatchObject({ module: '@example/fixture-notes/notes' })
  const file = path.join(dir, 'protobase.config.ts')
  expect(await readFile(file, 'utf8')).toContain('"./.modules/feature/module"')
  if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o666 & ~process.umask())
})

const installModule = async (dir: string, sourceText = source) => {
  const moduleDir = await writeModule(dir, `node_modules/${fixture.package}`, sourceText)
  await writeFile(path.join(moduleDir, 'package.json'), JSON.stringify({
    name: fixture.package, type: 'module', version: fixture.version,
    exports: { import: './module.ts' },
    protobaseModule: fixture,
  }))
}

it('adds a package installed only in the app when the config file is absent', async () => {
  const dir = await project()
  await installModule(dir)
  await expect(addModules(dir, [fixture.package])).resolves.toMatchObject({ module: '@example/fixture-notes/notes' })
  const [selected] = await readSelection(dir)
  expect(selected?.module.manifest).toEqual(fixture)
})

it('checks effective options from a direct constructor and accepts its defaults', async () => {
  const dir = await project()
  await writeModule(dir, 'feature')
  await writeConfig(dir, 'notes', 'notes({ label: "Saved" })')
  await expect(editModule(dir, 'configure', 'notes', '{}')).resolves.toEqual({ action: 'configure', module: '@example/fixture-notes/notes' })
  const [selected] = await readSelection(dir)
  expect(selected?.module.options).toEqual({ label: 'Notes' })
})

it('leaves the config intact when a direct wrapper ignores the requested options', async () => {
  const dir = await project()
  await writeModule(dir, 'feature')
  const { file, text } = await writeConfig(dir, 'saved', 'saved()')
  await expect(editModule(dir, 'configure', 'notes', '{"label":"Notes"}'))
    .rejects.toThrow('Pass {"label":"Notes"} to the constructor for @example/fixture-notes/notes.')
  expect(await readFile(file, 'utf8')).toBe(text)
})

it('names every module a group would lose and leaves the config intact', async () => {
  const dir = await project()
  await writeModule(dir, 'feature')
  const { file, text } = await writeConfig(dir, 'group', 'group({ notes: true })')
  await expect(editModule(dir, 'remove', 'notes')).rejects.toThrow(
    'Modules the proposed edit would disable: @example/fixture-notes/notes, @example/fixture-notes/links.',
  )
  expect(await readFile(file, 'utf8')).toBe(text)
})

it('prints manual instructions when removing a group option still selects the module', async () => {
  const dir = await project()
  await writeModule(dir, 'feature', `${source}
export const defaultGroup = ({ notes: enabled = true } = {}) => enabled ? [notes()] : []
`)
  const { file, text } = await writeConfig(dir, 'defaultGroup', 'defaultGroup({ notes: true })')
  await expect(editModule(dir, 'remove', 'notes')).rejects.toThrow(
    'Turn off @example/fixture-notes/notes in defaultGroup, or replace the group with the individual module calls you want to keep.',
  )
  expect(await readFile(file, 'utf8')).toBe(text)
})

it('removes a module and its unused import', async () => {
  const dir = await project()
  await writeModule(dir, 'feature')
  const { file } = await writeConfig(dir, 'notes', 'notes()')
  await expect(editModule(dir, 'remove', 'notes')).resolves.toEqual({ action: 'remove', module: '@example/fixture-notes/notes' })
  expect(await readFile(file, 'utf8')).toBe(`import { defineConfig } from '@protobase/config'
export default defineConfig({ modules: [] })
`)
})

it('switches an ejected module to the local constructor and drops the package import', async () => {
  const dir = await project()
  await installModule(dir)
  const { file } = await writeConfig(dir, 'notes as selected', 'selected({ label: "Saved" })', fixture.package)
  const destination = path.join('modules', fixture.package, fixture.id)
  await expect(editModule(dir, 'eject', 'notes')).resolves.toEqual({
    action: 'eject', module: '@example/fixture-notes/notes', source: destination, version: fixture.version,
  })
  const text = await readFile(file, 'utf8')
  expect(text).toContain('"./modules/@example/fixture-notes/notes/module"')
  expect(text).not.toContain(`from '${fixture.package}'`)
  const [selected] = await readSelection(dir)
  expect(selected?.module.options).toEqual({ label: 'Saved' })
})

it('preserves options a group supplies for a true member without pinning its implicit defaults', async () => {
  const dir = await project()
  await installModule(dir, source.replace(
    "({ label = 'Notes' } = {}) => ({ entry: import.meta.url, manifest, options: { label } })",
    "(configuredOptions = {}) => ({ entry: import.meta.url, manifest, configuredOptions, options: { label: 'Notes', size: 2, ...configuredOptions } })",
  ) + `
export const collection = ({ notes: enabled } = {}) => enabled === true ? [notes({ label: 'Saved' })] : enabled ? [enabled] : []
`)
  await writeConfig(dir, 'collection', 'collection({ notes: true })', fixture.package)
  await editModule(dir, 'eject', 'notes')
  const [selected] = await readSelection(dir)
  expect(selected?.module.entry).toContain('/modules/@example/fixture-notes/notes/module.ts')
  expect(selected?.module.configuredOptions).toEqual({ label: 'Saved' })
  expect(selected?.module.options).toEqual({ label: 'Saved', size: 2 })
})

it.each(['collection({ notes: true })', 'selected'])('keeps environment values out of the config and manual ejection instructions for %s', async (selection) => {
  const dir = await project()
  const secret = 'fixture-group-environment-value'
  vi.stubEnv('FIXTURE_NOTES_EJECT_TOKEN', secret)
  try {
    await installModule(dir, source + `
export const collection = ({ notes: enabled } = {}) => enabled
  ? [{ ...notes(), configuredOptions: { connection: [{ token: process.env.FIXTURE_NOTES_EJECT_TOKEN }] } }]
  : []
export const selected = collection({ notes: true })
`)
    const { file, text } = await writeConfig(dir, 'collection, selected', selection, fixture.package)
    const message = await editModule(dir, 'eject', 'notes').catch((error: Error) => error.message)
    expect(message).toContain('Read option "connection" from the environment in that call.')
    expect(message).not.toContain(secret)
    expect(await readFile(file, 'utf8')).toBe(text)
    expect(await readdir(dir)).not.toContain('modules')
  } finally {
    vi.unstubAllEnvs()
  }
})
