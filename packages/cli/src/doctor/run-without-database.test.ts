import path from 'node:path'
import type { ProtobaseConfig } from '@protobase/config'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mergeConfig } from '../config/merge-config'
import type { Snapshot } from '../migration/snapshot/snapshot-file'
import { runDoctorWithoutDatabase } from './run-without-database'
import { checkServerBuild } from './startup'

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

describe('doctor without a database', () => {
  afterEach(() => {
    edit.snapshot = (snapshot) => snapshot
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
