import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { AppModule } from '@protobase/config'
import { defineRoles, f, resource } from '@protobase/schema'
import { expect, it } from 'vitest'
import { projectRoles } from '../config/project-parts'
import { conventionModuleFiles, conventionModuleFolders } from '../config/convention-modules'
import { sourceFiles, type ProjectFiles } from '../config/project-files'
import { composeModules } from './compose'

const module = (id: string, config?: AppModule['config']): AppModule => ({
  entry: `file:///fixtures/${id}/module.ts`,
  manifest: { package: 'fixtures', id, export: id, version: '1.0.0', protobase: '*', options: {} },
  options: {}, config,
})

const files = (options: Partial<ProjectFiles> = {}): ProjectFiles => ({
  functions: {}, module: () => undefined, folder: () => [], package: async () => ({}), ...options,
})
const rows = (name: string, table: string) => resource(name).table(table).fields({ id: f.integer() }).primaryKey((r) => r.id)
const sources = (name: string, table: string) => files({ resources: async () => ({ rows: rows(name, table) }) })
const rolesFile = (role: unknown) =>
  files({ module: (file) => file === 'config/roles.ts' ? async () => ({ default: role }) : undefined })
const roles = () => rolesFile(defineRoles({ writer: [] }))

it.each([
  { kind: 'resource "rows"', one: sources('rows', 'first'), two: sources('rows', 'second') },
  { kind: 'table "public.rows"', one: sources('first', 'rows'), two: sources('second', 'public.rows') },
  { kind: 'function "store"', one: files({ functions: { store: async () => ({}) } }), two: files({ functions: { store: async () => ({}) } }) },
  { kind: 'role "writer"', one: roles(), two: roles() },
])('names both modules defining the same $kind', async ({ kind, one, two }) => {
  const config = { modules: [module('first'), module('second')] }
  await expect(composeModules([{ config, files: files(), label: 'app' }], (module) => module.manifest.id === 'first' ? one : two, '1.0.0', () => undefined))
    .rejects.toThrow(`${kind} is defined twice, by module "fixtures/first" and by module "fixtures/second"`)
})

it('keeps the team resolver of an enabled module and names conflicting policies', async () => {
  const teamOf = () => ['other']
  const policy = (name: string, resolve: typeof teamOf) => rolesFile(defineRoles({ [name]: ['entries.read.team'] }, { teamOf: resolve }))
  const selection = [{ config: { modules: [module('first')] }, files: files(), label: 'app' }]
  const combined = await composeModules(selection, () => policy('reader', teamOf), '1.0.0', () => undefined)
  expect(await projectRoles(combined)).toHaveProperty('teamOf', teamOf)
  const config = { modules: [module('first'), module('second')] }
  await expect(composeModules([{ config, files: files(), label: 'app' }], ({ manifest }) =>
    policy(manifest.id, manifest.id === 'first' ? teamOf : () => ['different']), '1.0.0', () => undefined))
    .rejects.toThrow('The team resolver "teamOf" is defined twice, by module "fixtures/first" and by module "fixtures/second"')
})

it.each([
  { config: { auth: false }, key: 'auth' },
  { config: { authenticate: { jwksUrl: 'https://auth.example/jwks' } }, key: 'authenticate' },
  { config: { files: { trustedHosts: ['images.example.com'] } }, key: 'files.trustedHosts' },
  { config: { files: { providers: { public: { kind: 'custom' } } } }, key: 'files.providers' },
  { config: { realtime: {} }, key: 'realtime' },
  { config: { futureSetting: true } as AppModule['config'], key: 'futureSetting' },
] satisfies Array<{ config: AppModule['config']; key: string }>)('leaves $key settings to the app', async ({ config, key }) => {
  const selection = [{ config: { modules: [module('first', config)] }, files: files(), label: 'app' }]
  await expect(composeModules(selection, () => files(), '1.0.0', () => undefined))
    .rejects.toThrow(`The module "fixtures/first" declares app-wide configuration: put ${key} in the app's protobase.config.ts.`)
})

it('combines named settings from modules with the app settings', async () => {
  const first = module('first', { jobs: { refresh: {} }, files: { types: { 'application/vnd.example.note+json': ['note.json'] } } })
  const second = module('second', { jobs: { archive: {} }, writeHooks: ['validate'] })
  const config = { modules: [first, second], files: { trustedHosts: ['images.example.com'] } }
  const composed = await composeModules([{ config, files: files(), label: 'app' }], () => files(), '1.0.0', () => undefined)
  expect(Object.keys(composed.jobs)).toEqual(['refresh', 'archive'])
  expect(composed.writeHooks.map(({ name }) => name)).toEqual(['validate'])
  expect(composed.files).toEqual({ types: { 'application/vnd.example.note+json': ['note.json'] }, trustedHosts: ['images.example.com'] })
})

it('matches a requirement for an explicitly disabled setting', async () => {
  const first: AppModule = {
    ...module('first'),
    appSettings: [{ path: 'auth', value: false, reason: 'Requires the app to turn off built-in sign-in' }],
  }
  const config = { modules: [first], auth: false as const }
  await expect(composeModules([{ config, files: files(), label: 'app' }], () => files(), '1.0.0', () => undefined))
    .resolves.toHaveProperty('appModules', [first])
})

it('matches job declarations and checks write-hook names in app merge order', async () => {
  const first: AppModule = {
    ...module('first'),
    appSettings: [
      { path: 'jobs.cleanup.schedule', value: '0 3 * * *', reason: 'Clean up expired data each night' },
      { path: 'writeHooks', value: ['prepare', 'validate'], reason: 'Prepare records before validation' },
    ],
  }
  const selection = [
    { config: { writeHooks: ['prepare'] }, files: files(), label: 'extension' },
    { config: { modules: [first], jobs: { cleanup: { schedule: '0 3 * * *' } }, writeHooks: ['validate'] }, files: files(), label: 'app' },
  ]
  await expect(composeModules(selection, () => files(), '1.0.0', () => undefined)).resolves.toHaveProperty('appModules', [first])
})

it('checks the default API path unless the app sets its own', async () => {
  const first: AppModule = {
    ...module('first'),
    appSettings: [{ path: 'apiPath', value: '/api/v1', reason: 'Uses the default path for records' }],
  }
  const source = { config: { modules: [first] }, files: files(), label: 'app' }
  await expect(composeModules([source], () => files(), '1.0.0', () => undefined)).resolves.toHaveProperty('appModules', [first])
  await expect(composeModules([{ ...source, config: { ...source.config, apiPath: '/custom/v1' } }], () => files(), '1.0.0', () => undefined))
    .rejects.toThrow('fixtures/first needs apiPath to contain "/api/v1" (found set to a different value)')
})

it('rejects a module auth folder before loading its files', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-module-auth-'))
  try {
    const auth = ['auth/authenticate.ts', 'auth/hooks.ts', 'auth/mailer.ts', 'auth/nested/other.js']
    await mkdir(path.join(dir, 'auth/nested'), { recursive: true })
    await Promise.all(auth.map((file) => writeFile(path.join(dir, file), 'throw new Error("Must not load")')))
    const selection = [{ config: { modules: [module('first')] }, files: files(), label: 'app' }]
    const moduleFiles = sourceFiles(dir, async () => { throw new Error('Must not load') })
    await expect(composeModules(selection, () => moduleFiles, '1.0.0', () => undefined))
      .rejects.toThrow(`The module "fixtures/first" declares app-wide configuration: put ${auth.join(', ')} in the app.`)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

const namedContributions = new Set([
  'assistant/tools.ts', 'config/roles.ts', 'mcp/tools.ts',
  'derived/example.ts', 'hooks/example.ts', 'jobs/example.ts', 'workflows/plugins/example.ts',
])

it.each([...conventionModuleFiles, ...conventionModuleFolders.map((folder) => `${folder}/example.ts`)])(
  'classifies the %s convention before loading it',
  async (file) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'protobase-module-conventions-'))
    try {
      const full = path.join(dir, file)
      await mkdir(path.dirname(full), { recursive: true })
      await writeFile(full, 'throw new Error("Must not load app-only conventions")')
      const allowed = namedContributions.has(file)
      const moduleSource = sourceFiles(dir, async (imports) => {
        if (!allowed) throw new Error('Must not load app-only conventions')
        return imports.map(() => ({}))
      })
      const selection = [{ config: { modules: [module('first')] }, files: files(), label: 'app' }]
      const composed = composeModules(selection, () => moduleSource, '1.0.0', () => undefined)
      if (allowed) await expect(composed).resolves.toHaveProperty('appModules', [selection[0]!.config.modules[0]])
      else await expect(composed).rejects.toThrow(`The module "fixtures/first" declares app-wide configuration: put ${file} in the app.`)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  },
)
