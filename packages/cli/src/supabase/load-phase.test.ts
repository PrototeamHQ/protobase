import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { writeCustomMigration } from '../migration/snapshot/custom'
import { loadMigrationConfig } from '../migration/load-project'
import { authOf, cleanProjects, migrate, migrationsOf, newProject } from '../migration/snapshot/project-fixture'
import { readSnapshot, snapshotFile } from '../migration/snapshot/snapshot-file'
import { writeCronJobs } from './cron-jobs-write'
import { importState, type ImportManifest } from './import-state'
import { recordFrameworkSchema, runLoadPhase } from './load-phase'

afterEach(cleanProjects)

it('refuses a snapshot the recording would refuse before it loads any data', async () => {
  const projectDir = await newProject()
  await migrate(projectDir, authOf())
  await writeCustomMigration({ projectDir, dir: migrationsOf(projectDir), name: 'rename_sessions', recordConfig: true, auth: authOf({ tables: { session: { name: 'sessions' } } }), protobaseVersion: '1.0.0', newId: () => 'rename-id' })
  await rm(path.join(projectDir, snapshotFile))
  await writeFile(path.join(migrationsOf(projectDir), '002_supabase_schema.sql'), 'select 1;\n')
  const state = importState(projectDir)
  await mkdir(path.dirname(state.data), { recursive: true })
  await state.writeManifest({ migration: '002_supabase_schema.sql' } as ImportManifest)
  await writeFile(state.data, 'select 1;\n')
  const options = { targetUrl: 'postgres://localhost:1/none', targetEnv: 'DATABASE_URL', projectDir, migrationsDir: migrationsOf(projectDir), configDir: path.join(projectDir, 'config') }
  await expect(runLoadPhase(options, () => {})).rejects.toThrow(`001_rename_sessions.sql records the framework's schema, and the project has no ${snapshotFile}`)
})

it("records the jobs the import adds to a config loaded before, which the recording reads again", async () => {
  const projectDir = await newProject()
  await writeFile(path.join(projectDir, 'protobase.config.ts'), "export default { url: 'http://localhost:1', auth: false }\n")
  await loadMigrationConfig(projectDir)
  await writeCronJobs(projectDir, [{ name: 'nightly', file: 'nightly', timezone: undefined, schedule: '0 3 * * *', command: 'select 1' }])

  await recordFrameworkSchema(projectDir, migrationsOf(projectDir))
  expect(Object.keys((await readSnapshot(projectDir))!.model.modules ?? {})).toContain('jobs')
})

it('reads the config again in a project under a node_modules folder, whose files are imported by URL', async () => {
  const projectDir = path.join(await newProject(), 'node_modules', 'app')
  await mkdir(projectDir, { recursive: true })
  await writeFile(path.join(projectDir, 'protobase.config.ts'), "export default { url: 'http://localhost:1', auth: false }\n")
  await writeCronJobs(projectDir, [{ name: 'nightly', file: 'nightly', timezone: undefined, schedule: '0 3 * * *', command: 'select 1' }])

  await recordFrameworkSchema(projectDir, migrationsOf(projectDir))
  expect(Object.keys((await readSnapshot(projectDir))!.model.modules ?? {})).toContain('jobs')
})

it('records the resources the scaffold writes into a config/index.ts loaded before', async () => {
  const projectDir = await newProject()
  await writeFile(path.join(projectDir, 'protobase.config.ts'), "export default { url: 'http://localhost:1', auth: false }\n")
  await mkdir(path.join(projectDir, 'config'), { recursive: true })
  await writeFile(path.join(projectDir, 'config/index.ts'), 'export {}\n')
  await loadMigrationConfig(projectDir)
  await writeFile(
    path.join(projectDir, 'config/index.ts'),
    "import { f, resource } from '@protobase/schema'\nexport const notes = resource('notes').table('notes').fields({ id: f.integer() }).primaryKey((r) => r.id).events((e) => e.crud())\n",
  )

  await recordFrameworkSchema(projectDir, migrationsOf(projectDir))
  expect(Object.keys((await readSnapshot(projectDir))!.model.modules ?? {})).toContain('changes')
})

it('reads a module two config files share as one, as `protobase migration` loads them', async () => {
  const projectDir = await newProject()
  await writeFile(path.join(projectDir, 'protobase.config.ts'), "export default { url: 'http://localhost:1', auth: false }\n")
  await mkdir(path.join(projectDir, 'config/notes'), { recursive: true })
  await writeFile(path.join(projectDir, 'config/data.ts'), "import { f, resource } from '@protobase/schema'\nexport const notes = resource('notes').table('notes').fields({ id: f.integer() }).primaryKey((r) => r.id).events((e) => e.crud())\n")
  await writeFile(path.join(projectDir, 'config/index.ts'), "export { notes } from './data'\n")
  await writeFile(path.join(projectDir, 'config/notes/ui.ts'), "export { notes } from '../data'\n")

  await recordFrameworkSchema(projectDir, migrationsOf(projectDir))
  expect(Object.keys((await readSnapshot(projectDir))!.model.modules ?? {})).toContain('changes')
})

it('reads a config file another one imports as one, as `protobase migration` loads them', async () => {
  const projectDir = await newProject()
  await writeFile(path.join(projectDir, 'protobase.config.ts'), "export default { url: 'http://localhost:1', auth: false }\n")
  await mkdir(path.join(projectDir, 'config/notes'), { recursive: true })
  await writeFile(path.join(projectDir, 'config/notes/ui.ts'), "import { f, resource } from '@protobase/schema'\nexport const notes = resource('notes').table('notes').fields({ id: f.integer() }).primaryKey((r) => r.id).events((e) => e.crud())\n")
  await writeFile(path.join(projectDir, 'config/index.ts'), "export { notes } from './notes/ui'\n")

  await recordFrameworkSchema(projectDir, migrationsOf(projectDir))
  expect(Object.keys((await readSnapshot(projectDir))!.model.modules ?? {})).toContain('changes')
})
