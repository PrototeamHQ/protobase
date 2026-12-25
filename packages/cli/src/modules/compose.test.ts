import type { AppModule } from '@protobase/config'
import { defineRoles, f, resource } from '@protobase/schema'
import { expect, it } from 'vitest'
import { projectMailer } from '../config/build-project'
import { withDefaults } from '../config/config-defaults'
import { projectRoles } from '../config/project-parts'
import type { ProjectFiles } from '../config/project-files'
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

it.each([{ auth: {} }, { auth: false }, { authenticate: { jwksUrl: 'https://auth.example/jwks' } }] as const)(
  "keeps the app's sign-in hooks and mailer with module settings %j",
  async (settings) => {
    const hooks = { before: () => {} }
    const mailer = { send: () => {} }
    const app = files({ module: (file) => {
      if (file === 'auth/hooks.ts') return async () => hooks
      if (file === 'auth/mailer.ts') return async () => ({ default: mailer })
    } })
    const selection = [{ config: { modules: [module('first', settings)] }, files: app, label: 'app' }]
    const combined = withDefaults(await composeModules(selection, () => files(), '1.0.0', () => undefined), 'tool', {})
    expect(combined.auth).toEqual({})
    expect(await combined.authFiles?.module('auth/hooks.ts')?.()).toBe(hooks)
    expect(await projectMailer(combined)).toBe(mailer)
  },
)

it.each(['auth/hooks.ts', 'auth/mailer.ts'])('names the app and module when both declare %s', async (name) => {
  const auth = () => files({ module: (file) => file === name ? async () => ({}) : undefined })
  const selection = [{ config: { modules: [module('first', { auth: {} })] }, files: auth(), label: 'app' }]
  await expect(composeModules(selection, auth, '1.0.0', () => undefined))
    .rejects.toThrow(`The auth file "${name}" is defined twice, by app and by module "fixtures/first"`)
})
