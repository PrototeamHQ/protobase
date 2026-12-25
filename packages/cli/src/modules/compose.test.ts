import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { AppModule } from '@protobase/config'
import { defineRoles, f, resource } from '@protobase/schema'
import { expect, it } from 'vitest'
import { projectRoles } from '../config/project-parts'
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
] as const)('leaves $key settings to the app', async ({ config, key }) => {
  const selection = [{ config: { modules: [module('first', config)] }, files: files(), label: 'app' }]
  await expect(composeModules(selection, () => files(), '1.0.0', () => undefined))
    .rejects.toThrow(`The module "fixtures/first" declares sign-in configuration. Sign-in belongs to the app: put ${key} in the app's protobase.config.ts.`)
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
      .rejects.toThrow(`The module "fixtures/first" declares sign-in configuration. Sign-in belongs to the app: put ${auth.join(', ')} in the app.`)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
