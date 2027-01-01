import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ProtobaseConfig } from '@protobase/config'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mergeConfig } from '../config/merge-config'
import type { Snapshot } from '../migration/snapshot/snapshot-file'
import { checkServerBuild } from './startup'
import { runDoctorWithoutDatabase } from './run-without-database'

// Building the app's sign-in gives its pool, which connects nothing until a query.
vi.unmock('pg')

// What a test changes of the snapshot as the project has it, such as a column the sign-in store had under another name.
const edit = vi.hoisted(() => ({ snapshot: (snapshot: Snapshot) => snapshot }))

vi.mock('../migration/snapshot/snapshot-file', async (original) => {
  const actual = await original<typeof import('../migration/snapshot/snapshot-file')>()
  return { ...actual, readSnapshot: async (projectDir: string) => edit.snapshot((await actual.readSnapshot(projectDir))!) }
})

const appDir = (app: string) => path.join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'apps', app)

const doctor = async (projectDir: string) => {
  let text = ''
  const result = await runDoctorWithoutDatabase({ configDir: path.join(projectDir, 'config'), projectDir }, (chunk) => (text += chunk))
  return { ...result, text }
}

it('checks the connect page function in the server build shared by serve and doctor', async () => {
  const files = { functions: {}, module: () => undefined, folder: () => [], package: async () => ({}) }
  const config = { url: 'https://app.example.com', sources: [{ label: 'app', files }], jobs: {}, writeHooks: [] }
  const mcp = { connectPageSection: 'choices' }
  await expect(checkServerBuild({ ...config, auth: { mcp } })).rejects.toThrow('auth.mcp.connectPageSection requires auth.openIdProvider')
  const auth = { openIdProvider: true as const, mcp }
  await expect(checkServerBuild({ ...config, auth })).rejects.toThrow('auth.mcp.connectPageSection names an unknown function "choices"')
  const functions = { choices: async () => ({ default: () => new Response() }) }
  const app = { ...config, auth, sources: [{ label: 'app', files: { ...files, functions } }] }
  await expect(checkServerBuild(app)).resolves.toBeUndefined()
  await expect(checkServerBuild({ ...app, mcpEndpoint: { instructions: 'Read only', writes: { rolesWithoutApproval: [] } } })).resolves.toBeUndefined()
  await expect(checkServerBuild({ ...app, mcpEndpoint: { sql: true } })).rejects.toThrow('mcpEndpoint.sql cannot be set with auth.mcp.connectPageSection')
  for (const writes of [true, false, { resources: ['tasks'] }]) {
    await expect(checkServerBuild({ ...app, mcpEndpoint: { writes } })).rejects.toThrow(/auth.mcp.connectPageSection.*mcpEndpoint.writes/)
  }
})

it('reports invalid MCP addresses in the server build doctor runs without a database', async () => {
  const url = 'https://app.example.com'
  const files = { functions: {}, module: () => undefined, folder: () => [], package: async () => ({}) }
  const config = { url, sources: [{ label: 'app', files }], jobs: {}, writeHooks: [] }
  for (const address of ['https://*.example.com/tools', `${url}/api/mcp`, 'http://example.com/tools', 'https://other.example.com/api/jobs/drain', 'https://other.example.com/.well-known/webauthn', 'https://other.example.com/health', 'https://other.example.com/tools/']) {
    await expect(checkServerBuild({ ...config, auth: { mcp: { additionalUrls: [address] } } })).rejects.toThrow('auth.mcp')
  }
  for (const address of [`${url}/connect`, `${url}/connect/step`]) {
    const mcp = { connectPage: '/connect', additionalUrls: [address] }
    await expect(checkServerBuild({ ...config, auth: { mcp } })).rejects.toThrow(`${address} because auth.mcp.connectPage reserves /connect`)
  }
  const secondary = 'https://other.example.com'
  const origins = [secondary]
  await expect(checkServerBuild({ ...config, auth: { origins, mcp: { path: '/connect/step', connectPage: '/connect' } } })).rejects.toThrow('auth.mcp.connectPage reserves /connect')
  for (const address of [secondary, `${secondary}/connect`, `${secondary}/-/sign-in`]) {
    const mcp = { connectPage: '/connect', additionalUrls: [address] }
    await expect(checkServerBuild({ ...config, auth: { origins, mcp } })).rejects.toThrow('auth.origins')
  }
  await expect(checkServerBuild({ ...config, apiPath: '/custom/v1', auth: { mcp: { additionalUrls: ['https://other.example.com/custom/meta'] } } })).rejects.toThrow('reserves /custom')
})

describe('doctor without a database', () => {
  afterEach(() => {
    edit.snapshot = (snapshot) => snapshot
  })

  it.each([false, true])('checks settings of a deliberately empty app (invalid settings: %s)', async (invalid) => {
    const projectDir = await mkdtemp(path.join(tmpdir(), 'protobase-doctor-empty-'))
    try {
      const configDir = path.join(projectDir, 'config')
      await mkdir(configDir)
      await Promise.all([
        writeFile(path.join(configDir, 'index.ts'), 'export {}\n'),
        writeFile(path.join(projectDir, 'protobase.config.json'), JSON.stringify({
          resources: 'none',
          auth: false,
          authenticate: { jwksUrl: 'https://auth.example.invalid/keys', issuer: 'https://auth.example.invalid' },
          ...(invalid && { jobz: {}, apiKeys: 'maybe' }),
        })),
      ])
      if (invalid) {
        await expect(doctor(projectDir)).rejects.toThrow(
          'Invalid config settings:\n  protobase.config.json · jobz: Unknown option. Did you mean "jobs"?\n' +
          '  protobase.config.json · apiKeys: Expected false or an object.',
        )
      } else {
        const { errors, text } = await doctor(projectDir)
        expect(errors).toBe(0)
        expect(text).toContain("Checked 0 resources, and the server's build of the app, without a database: 0 errors, 0 warnings.")
      }
    } finally {
      await rm(projectDir, { recursive: true, force: true })
    }
  })

  it('passes an example from its config and migrations alone, and lists the checks it skipped', async () => {
    const { errors, skipped, text } = await doctor(appDir('real-estate'))
    expect(errors).toBe(0)
    expect(skipped).toEqual([
      'the tables, columns, types and keys of the resources, and the indexes their reads need',
      "the server's startup checks of the database's schemas, but for the change capture of the resources whose table a migration creates",
    ])
    expect(text).toContain(`Skipped without a database:\n  ${skipped[0]}\n`)
    expect(text).toMatch(/Checked 19 resources, and the server's build of the app, without a database: 0 errors, 0 warnings\.\n$/)
  }, 60_000)

  it('reports a sign-in store the snapshot records otherwise than the config asks for, as `protobase migration check` does', async () => {
    edit.snapshot = (snapshot) => {
      const session = snapshot.model.auth!.modules.auth!.tables.session!
      return { ...snapshot, model: { ...snapshot.model, auth: { ...snapshot.model.auth!, modules: { ...snapshot.model.auth!.modules, auth: { ...snapshot.model.auth!.modules.auth!, tables: { ...snapshot.model.auth!.modules.auth!.tables, session: { ...session, columns: { ...session.columns, token: 'session_token' } } } } } } } }
    }
    const { errors, issues } = await doctor(appDir('real-estate'))
    expect(errors).toBe(1)
    expect(issues).toEqual([{ severity: 'error', resource: 'sign-in', message: 'the auth store\'s modules.auth.session.columns.token is "session_token" in the snapshot and "token" now' }])
  }, 60_000)

  it.each([
    ['role', 'role "operator"'],
    ['function', 'function "deploy"'],
    ['rule', 'an access rule of "workspaces"'],
  ])('reports an undeclared action in a %s without connecting to Postgres', async (place, origin) => {
    const projectDir = await mkdtemp(path.join(tmpdir(), 'protobase-doctor-actions-'))
    const configDir = path.join(projectDir, 'config')
    const missing = 'workspaces.deply'
    try {
      await Promise.all([mkdir(configDir), mkdir(path.join(projectDir, 'functions'))])
      await Promise.all([
        symlink(path.join(appDir('../..'), 'node_modules'), path.join(projectDir, 'node_modules'), 'dir'),
        writeFile(path.join(projectDir, 'package.json'), JSON.stringify({ type: 'module', dependencies: { '@protobase/config': '*' } })),
        writeFile(path.join(projectDir, 'protobase.config.ts'), 'export default { auth: false, authenticate: { jwksUrl: "https://auth.example.invalid/keys", issuer: "https://auth.example.invalid" } }'),
        writeFile(path.join(configDir, 'index.ts'), `
import { defineRoles, f, resource } from '@protobase/schema'
const rules = defineRoles({ admin: ['*'] })
export const workspaces = resource('workspaces').table('workspaces')
  .fields({ id: f.integer() }).primaryKey((r) => r.id).actionCapabilities({ deploy: 'Deploy' })
  ${place === 'rule' ? `.access({ update: rules.is('admin').and(rules.can('${missing}')) })` : ''}
`),
        writeFile(path.join(configDir, 'roles.ts'), `
import { defineRoles } from '@protobase/schema'
import { workspaces } from './index'
export const roles = defineRoles({ operator: [${place === 'role' ? `'${missing}'` : "workspaces.actionCapability('deploy')"}] })
`),
        writeFile(path.join(projectDir, 'functions', 'deploy.ts'), `
import { defineFunction } from '@protobase/server'
import { workspaces } from '../config/index'
export default defineFunction(
  { capability: ${place === 'function' ? `'${missing}'` : "workspaces.actionCapability('deploy')"} },
  () => new Response(null, { status: 204 }),
)
`),
      ])
      await expect(doctor(projectDir)).rejects.toThrow(`Invalid capability "${missing}" in ${origin}`)
    } finally {
      await rm(projectDir, { recursive: true, force: true })
    }
  })

  it('passes a view sorted by a declared lookup field', async () => {
    const projectDir = await mkdtemp(path.join(tmpdir(), 'protobase-doctor-lookup-'))
    try {
      const configDir = path.join(projectDir, 'config')
      await mkdir(configDir)
      await Promise.all([
        symlink(path.join(appDir('../..'), 'node_modules'), path.join(projectDir, 'node_modules'), 'dir'),
        writeFile(path.join(projectDir, 'package.json'), JSON.stringify({ type: 'module', dependencies: { '@protobase/config': '*' } })),
        writeFile(path.join(projectDir, 'protobase.config.ts'), `
export default { auth: false, authenticate: { jwksUrl: 'https://auth.example.invalid/keys', issuer: 'https://auth.example.invalid' } }
`),
        writeFile(path.join(configDir, 'index.ts'), `
import { f, resource, view } from '@protobase/schema'
export const customers = resource('customers').table('customers')
  .fields({ id: f.integer(), name: f.text().sortable() }).primaryKey((r) => r.id)
export const orders = resource('orders').table('orders').fields({
  id: f.integer(), customer_id: f.relation('customers'),
  customer_name: f.text().lookup({ via: 'customer_id', field: 'name' }).sortable(),
}).primaryKey((r) => r.id)
export const ordersView = view('orders').list((r) => ({ columns: [r.id, r.customer_name], sort: [[r.customer_name, 'asc']] }))
`),
      ])
      const { issues, text } = await doctor(projectDir)
      expect(issues).toEqual([])
      expect(text).toContain("Checked 2 resources, and the server's build of the app, without a database: 0 errors, 0 warnings.")
    } finally {
      await rm(projectDir, { recursive: true, force: true })
    }
  })

  it('warns of two resources on one table, and still passes the build of the app', async () => {
    const projectDir = await mkdtemp(path.join(tmpdir(), 'protobase-doctor-shared-table-'))
    try {
      const configDir = path.join(projectDir, 'config')
      await mkdir(configDir)
      await Promise.all([
        symlink(path.join(appDir('../..'), 'node_modules'), path.join(projectDir, 'node_modules'), 'dir'),
        writeFile(path.join(projectDir, 'package.json'), JSON.stringify({ type: 'module', dependencies: { '@protobase/config': '*' } })),
        writeFile(path.join(projectDir, 'protobase.config.ts'), `
export default { auth: false, authenticate: { jwksUrl: 'https://auth.example.invalid/keys', issuer: 'https://auth.example.invalid' } }
`),
        writeFile(path.join(configDir, 'index.ts'), `
import { f, resource } from '@protobase/schema'
export const calls = resource('calls').table('calls').fields({ id: f.integer() }).primaryKey((r) => r.id)
export const myCalls = resource('my_calls').table('calls').fields({ id: f.integer() }).primaryKey((r) => r.id)
`),
      ])
      const { errors, issues, text } = await doctor(projectDir)
      expect(errors).toBe(0)
      expect(issues).toEqual([expect.objectContaining({ severity: 'warning', resource: 'calls, my_calls' })])
      expect(text).toContain("Checked 2 resources, and the server's build of the app, without a database: 0 errors, 1 warnings.")
    } finally {
      await rm(projectDir, { recursive: true, force: true })
    }
  })

  it('reports view and relation errors together and combines --config with selected modules', async () => {
    const projectDir = await mkdtemp(path.join(tmpdir(), 'protobase-doctor-modules-'))
    const configDir = path.join(projectDir, 'alternate')
    const moduleDir = path.join(projectDir, 'modules/notes')
    const conventional = path.join(projectDir, 'config')
    try {
      await Promise.all([configDir, path.join(moduleDir, 'config'), conventional].map((dir) => mkdir(dir, { recursive: true })))
      await Promise.all([
        symlink(path.join(appDir('../..'), 'node_modules'), path.join(projectDir, 'node_modules'), 'dir'),
        writeFile(path.join(projectDir, 'package.json'), JSON.stringify({ type: 'module', dependencies: { '@protobase/config': '*' } })),
        writeFile(path.join(projectDir, 'protobase.config.ts'), `
import { notes } from './modules/notes/module'
export default { auth: false, modules: [notes()] }
`),
        writeFile(path.join(conventional, 'index.ts'), "throw new Error('Doctor must use the requested folder')"),
        writeFile(path.join(moduleDir, 'module.ts'), `
import { defineModule } from '@protobase/config'
import { z } from 'zod'
export const notes = defineModule(import.meta.url, { id: 'notes', package: 'module-fixtures', export: 'notes', version: '1.0.0', protobase: '*' }, z.object({}))
`),
        writeFile(path.join(moduleDir, 'config/index.ts'), `
import { f, resource } from '@protobase/schema'
export const notes = resource('notes').table('notes').fields({ id: f.integer() }).primaryKey((r) => r.id)
`),
        writeFile(path.join(configDir, 'index.ts'), `
import { f, resource, view } from '@protobase/schema'
export const entries = resource('entries').table('entries').fields({
  id: f.integer(), note_id: f.relation('notes'), missing_id: f.relation('missing'), label: f.text(),
}).primaryKey((r) => r.id)
export const entriesView = view('entries')
  .list((r) => ({ columns: [r.id], filter: 'id =' }))
  .filters((r, widgets) => [widgets.facets(r.label)])
`),
      ])
      let output = ''
      const { errors, issues } = await runDoctorWithoutDatabase({ configDir, projectDir }, (chunk) => (output += chunk))
      expect(errors).toBe(2)
      expect(issues.map(({ resource }) => resource)).toEqual(['views', 'entries'])
      expect(output).toContain('the facets filter uses "label", which is not filterable')
      expect(output).toContain("the list's filter:")
      expect(output).toContain('missing_id: points to resource "missing"')
      expect(output).toContain('Checked 2 resources without a database: 2 errors')
    } finally {
      await rm(projectDir, { recursive: true, force: true })
    }
  })
})

describe('the people audience in the server build', () => {
  const roles = ['staff', 'customer']
  const build = (config: ProtobaseConfig) => checkServerBuild(mergeConfig({
    config: { auth: { roles }, ...config },
    files: { functions: {}, module: () => undefined, folder: () => [], package: async () => ({}) },
    label: 'app',
  }))

  it('names the setting for status and calls with organizations off', async () => {
    await expect(build({ status: {} })).rejects.toThrow('status needs auth.people with organizations off')
    await expect(build({ calls: { backend: { kind: 'peer' } } })).rejects.toThrow('calls needs auth.people with organizations off')
  })

  it('builds a role-based audience without reading a database', async () => {
    await expect(build({ auth: { roles, people: ['staff'] }, status: {} })).resolves.toBeUndefined()
  })
})
