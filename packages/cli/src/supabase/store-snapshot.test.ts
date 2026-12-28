import { existsSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { noInput } from '@protobase/server/internal'
import { writeCustomMigration } from '../migration/snapshot/custom'
import { authOf, cleanProjects, migrate, migrationsOf, newProject } from '../migration/snapshot/project-fixture'
import { recordMigration } from '../migration/snapshot/run-migration'
import { readSnapshot, snapshotFile, writeSnapshot } from '../migration/snapshot/snapshot-file'
import { recordFrameworkSchema } from './load-phase'
import { useSupabaseUsers } from './project-users'
import { removeStoreSnapshot } from './store-snapshot'

afterEach(cleanProjects)

it("removes the snapshot of a project whose auth store it records, which the steps recorded next start again", async () => {
  const projectDir = await newProject()
  await migrate(projectDir, authOf())
  await removeStoreSnapshot(projectDir, migrationsOf(projectDir))
  expect(existsSync(path.join(projectDir, snapshotFile))).toBe(false)
})

it('keeps the snapshot of a project with sign-in off', async () => {
  const projectDir = await newProject()
  await recordMigration({ projectDir, dir: migrationsOf(projectDir), auth: undefined, modules: { limits: noInput }, database: undefined, protobaseVersion: '1.0.0', newId: () => 'limits-id' })
  await removeStoreSnapshot(projectDir, migrationsOf(projectDir))
  expect(existsSync(path.join(projectDir, snapshotFile))).toBe(true)
})

it('preserves disabled app module settings while replacing the auth store and recording its new model', async () => {
  const projectDir = await newProject()
  await migrate(projectDir, authOf())
  const previous = (await readSnapshot(projectDir))!
  const appModules = { 'fixture-modules/notes': { version: '1.0.0', installation: 'installed-again', settings: { layout: 'list' } } }
  await writeSnapshot(projectDir, { ...previous, decisions: { ...previous.decisions, appModules } })
  await writeFile(path.join(projectDir, 'protobase.config.ts'), "export default { url: 'http://localhost:1', auth: {} }\n")

  await removeStoreSnapshot(projectDir, migrationsOf(projectDir))
  const reset = await readSnapshot(projectDir)
  expect(reset?.model).toEqual({})
  expect(reset?.decisions.appModules).toEqual(appModules)

  await recordFrameworkSchema(projectDir, migrationsOf(projectDir))
  const rebuilt = await readSnapshot(projectDir)
  expect(rebuilt?.model.auth).toBeDefined()
  expect(rebuilt?.decisions.appModules).toEqual(appModules)
})

it('refuses, deleting nothing, while a migration that stays states the model of the store only the snapshot records', async () => {
  const projectDir = await newProject()
  await migrate(projectDir, authOf())
  const renamed = authOf({ tables: { session: { name: 'sessions' } } })
  await writeCustomMigration({ projectDir, dir: migrationsOf(projectDir), name: 'rename_sessions', recordConfig: true, auth: renamed, protobaseVersion: '1.0.0', newId: () => 'rename-id' })
  await expect(removeStoreSnapshot(projectDir, migrationsOf(projectDir))).rejects.toThrow("001_rename_sessions.sql states the model of the auth store Supabase's users replace")
  expect(existsSync(path.join(projectDir, snapshotFile))).toBe(true)
})

it("refuses to sign in on Supabase's users, changing nothing, when organizations are on without the role of the users there", async () => {
  const projectDir = await newProject()
  await migrate(projectDir, authOf({}, true))
  const config = "export default { url: 'http://localhost:1', auth: { organizations: { enabled: true, default: { id: 'main', name: 'Main', slug: 'main' } } } }\n"
  await writeFile(path.join(projectDir, 'protobase.config.ts'), config)
  const snapshot = await readFile(path.join(projectDir, snapshotFile), 'utf8')

  await expect(useSupabaseUsers(projectDir, () => {})).rejects.toThrow('organizations.existingUsersRole is not set, and organizations turn on')
  expect(await readFile(path.join(projectDir, snapshotFile), 'utf8')).toBe(snapshot)
  expect(await readFile(path.join(projectDir, 'protobase.config.ts'), 'utf8')).toBe(config)
})

it("signs in on Supabase's users from the snapshot, keeping the organizations it recorded on while the config has them off", async () => {
  const projectDir = await newProject()
  await migrate(projectDir, authOf({}, true))
  const config = "export default { url: 'http://localhost:1', auth: { organizations: { enabled: false, default: { id: 'main', name: 'Main', slug: 'main' } } } }\n"
  await writeFile(path.join(projectDir, 'protobase.config.ts'), config)

  await useSupabaseUsers(projectDir, () => {})
  const snapshot = JSON.parse(await readFile(path.join(projectDir, snapshotFile), 'utf8'))
  expect(snapshot.model.auth.schema).toBe('app_auth')
  expect(snapshot.decisions.organizations).toEqual({ everOn: true, defaultOrganization: { id: 'main', name: 'Main', slug: 'main' } })
  expect(await readdir(migrationsOf(projectDir))).toEqual(['001_supabase_users.sql'])
})
