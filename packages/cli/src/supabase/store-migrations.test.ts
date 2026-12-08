import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { authMigrationTitle, migrationText } from '../auth/migration-file'
import { breaksOlderCodeNote } from '../migration/older-code/refusal'
import { noInput } from '@protobase/server/internal'
import { writeCustomMigration } from '../migration/snapshot/custom'
import { earlierIntro, earlierMigrate } from '../migration/snapshot/earlier-fixture'
import { authOf, cleanProjects, migrate, migrationsOf, newProject } from '../migration/snapshot/project-fixture'
import { snapshotFile } from '../migration/snapshot/snapshot-file'
import { useSupabaseUsers } from './project-users'
import { authStoreMigrations, removeStoreMigrations } from './store-migrations'

afterEach(cleanProjects)

// An auth migration under Protobase's header lines, as `protobase auth migration` writes one: the earlier file without
// the intro an earlier `protobase migration` opened its files with.
const authMigration = async (projectDir: string) => {
  await earlierMigrate(projectDir, authOf())
  const file = path.join(migrationsOf(projectDir), '001_auth.sql')
  await writeFile(file, (await readFile(file, 'utf8')).replace(`${earlierIntro}\n`, ''))
  return file
}

it('finds the migrations either command wrote for the auth schema, and none in a missing folder', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'store-migrations-'))
  await writeFile(path.join(dir, '001_auth.sql'), migrationText('create table "auth"."user" ("id" text);'))
  await writeFile(path.join(dir, '002_auth.sql'), '-- The auth schema changes this version of Protobase needs, written by `protobase migration`.\nselect 1;\n')
  await writeFile(path.join(dir, '003_auth_users.sql'), '-- Every user gets a row of the app.\nselect 1;\n')
  await writeFile(path.join(dir, '004_copied.sql'), '-- protobase:custom\n-- Copied from elsewhere:\n-- The auth schema changes this version of Protobase needs, written by `protobase migration`.\nselect 1;\n')
  await writeFile(path.join(dir, 'notes.md'), '-- The auth schema changes this version of Protobase needs, written by me.\n')
  expect(await authStoreMigrations(dir)).toEqual(['001_auth.sql', '002_auth.sql'])
  await rm(dir, { recursive: true })
  expect(await authStoreMigrations(dir)).toEqual([])
})

it('finds an auth migration under Protobase\'s header lines, with or without the intro an earlier `protobase migration` wrote', async () => {
  const projectDir = await newProject()
  await authMigration(projectDir)
  expect(await authStoreMigrations(migrationsOf(projectDir))).toEqual(['001_auth.sql'])
  const earlier = await newProject()
  await earlierMigrate(earlier, authOf())
  expect(await authStoreMigrations(migrationsOf(earlier))).toEqual(['001_auth.sql'])
})

it('refuses, deleting nothing, when Protobase wrote a migration that stays after the auth store\'s', async () => {
  const projectDir = await newProject()
  await earlierMigrate(projectDir, authOf())
  await writeCustomMigration({ projectDir, dir: migrationsOf(projectDir), name: 'own', recordConfig: false, auth: authOf(), protobaseVersion: '1.0.0', newId: () => 'custom-id' })
  const dir = migrationsOf(projectDir)
  const before = (await readdir(dir)).sort()
  expect(before).toHaveLength(2)
  await expect(removeStoreMigrations(projectDir, dir, ['001_auth.sql'])).rejects.toThrow(`${before[1]} was written by \`protobase migration\``)
  expect((await readdir(dir)).sort()).toEqual(before)
  expect(existsSync(path.join(projectDir, snapshotFile))).toBe(true)
})

it('removes the rate limits\' migration Protobase wrote with the auth store\'s, which the next migration writes again', async () => {
  const projectDir = await newProject()
  await earlierMigrate(projectDir, authOf())
  const dir = migrationsOf(projectDir)
  await earlierMigrate(projectDir, authOf(), { modules: { limits: noInput }, newId: () => 'limits-id' })
  expect((await readdir(dir)).sort()).toEqual(['001_auth.sql', '002_limits.sql'])
  await removeStoreMigrations(projectDir, dir, ['001_auth.sql'])
  expect(await readdir(dir)).toEqual([])
  expect(existsSync(path.join(projectDir, snapshotFile))).toBe(false)
})

it('refuses, deleting nothing, when a custom migration is named limits', async () => {
  const projectDir = await newProject()
  await earlierMigrate(projectDir, authOf())
  const dir = migrationsOf(projectDir)
  await writeCustomMigration({ projectDir, dir, name: 'limits', recordConfig: false, auth: authOf(), protobaseVersion: '1.0.0', newId: () => 'limits-id' })
  expect((await readdir(dir)).sort()).toEqual(['001_auth.sql', '002_limits.sql'])
  await expect(removeStoreMigrations(projectDir, dir, ['001_auth.sql'])).rejects.toThrow('002_limits.sql was written by `protobase migration`')
  expect((await readdir(dir)).sort()).toEqual(['001_auth.sql', '002_limits.sql'])
  expect(existsSync(path.join(projectDir, snapshotFile))).toBe(true)
})

it('finds an auth migration with Windows line endings', async () => {
  const projectDir = await newProject()
  const file = await authMigration(projectDir)
  await writeFile(file, (await readFile(file, 'utf8')).replaceAll('\n', '\r\n'))
  expect(await authStoreMigrations(migrationsOf(projectDir))).toEqual(['001_auth.sql'])
})

it('refuses, deleting nothing, when the auth migration Protobase wrote holds other features\' statements too', async () => {
  const projectDir = await newProject()
  await authMigration(projectDir)
  const dir = migrationsOf(projectDir)
  const mixed = path.join(dir, '001_auth_jobs.sql')
  await rename(path.join(dir, '001_auth.sql'), mixed)
  await writeFile(mixed, `${await readFile(mixed, 'utf8')}\n-- The jobs schema this version of Protobase needs.\ncreate schema "jobs";\n`)
  expect(await authStoreMigrations(dir)).toEqual(['001_auth_jobs.sql'])
  await expect(removeStoreMigrations(projectDir, dir, ['001_auth_jobs.sql'])).rejects.toThrow("001_auth_jobs.sql holds other features' statements")
  expect(await readdir(dir)).toEqual(['001_auth_jobs.sql'])
  expect(existsSync(path.join(projectDir, snapshotFile))).toBe(true)
})

it('finds an auth migration that breaks older code, under the note that says so', async () => {
  const projectDir = await newProject()
  await mkdir(migrationsOf(projectDir), { recursive: true })
  const text = `-- protobase:id breaking\n${earlierIntro}\n${breaksOlderCodeNote(["The sign-in modules' steps: it drops the column auth.session.token"])}\n-- ${authMigrationTitle}.\nselect 1;\n`
  await writeFile(path.join(migrationsOf(projectDir), '001_auth.sql'), text)
  expect(await authStoreMigrations(migrationsOf(projectDir))).toEqual(['001_auth.sql'])
})

it('removes the statements an auth migration runs once it commits with it, which no migration then precedes', async () => {
  const projectDir = await newProject()
  const dir = migrationsOf(projectDir)
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, '001_auth.sql'), `-- ${authMigrationTitle}.\nselect 1;\n`)
  await writeFile(path.join(dir, '001_auth.after.sql'), 'create index concurrently if not exists session_token on auth.session (token);\n')
  await removeStoreMigrations(projectDir, dir, ['001_auth.sql'])
  expect(await readdir(dir)).toEqual([])
})

it("removes the snapshot of a project whose auth store only it records, which the auth migration written next starts again", async () => {
  const projectDir = await newProject()
  await migrate(projectDir, authOf())
  expect(await authStoreMigrations(migrationsOf(projectDir))).toEqual([])
  await removeStoreMigrations(projectDir, migrationsOf(projectDir), [])
  expect(existsSync(path.join(projectDir, snapshotFile))).toBe(false)
})

it('refuses, deleting nothing, while a migration that stays states the model of the store only the snapshot records', async () => {
  const projectDir = await newProject()
  await migrate(projectDir, authOf())
  const renamed = authOf({ tables: { session: { name: 'sessions' } } })
  await writeCustomMigration({ projectDir, dir: migrationsOf(projectDir), name: 'rename_sessions', recordConfig: true, auth: renamed, protobaseVersion: '1.0.0', newId: () => 'rename-id' })
  await expect(removeStoreMigrations(projectDir, migrationsOf(projectDir), [])).rejects.toThrow("001_rename_sessions.sql states the model of the auth store Supabase's users replace")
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
