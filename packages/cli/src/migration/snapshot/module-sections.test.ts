import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { latestModules, noInput, schemaModules } from '@protobase/server/internal'
import { checkMigrations } from './check'
import { parseHeader } from './header'
import { authOf, cleanProjects, counterIds, migrationsOf, newProject } from './project-fixture'
import { recordMigration, type MigrationWritten } from './run-migration'
import { modelHash, readSnapshot, writeSnapshot } from './snapshot-file'

afterEach(cleanProjects)

// The schema modules' steps `protobase migration` recorded, as `migrate` applies them: those before the app's migrations, then those after.
const stepsText = ({ change }: MigrationWritten) => change && [...change.tables, ...change.objects].map(({ text }) => text).join('\n')

const withJobs = (projectDir: string, newId = counterIds()) =>
  recordMigration({ projectDir, dir: migrationsOf(projectDir), auth: authOf(), modules: { jobs: noInput }, database: undefined, protobaseVersion: '1.0.0', newId })

const jobs = latestModules({ jobs: noInput }).jobs!
const functionsVersion = jobs.replaceables.functions!
// The newest version of the functions the code of this version does not run on.
const breakingVersion = schemaModules.jobs.replaceables.find(({ name }) => name === 'functions')!.compatibleFrom - 1

describe('protobase migration with a schema module', () => {
  it("records the jobs schema in the snapshot alone, after the auth store's steps", async () => {
    const dir = await newProject()
    const written = await withJobs(dir)
    const text = stepsText(written)!
    expect(written.change!.breaks).toEqual([])
    expect(written.file).toBeUndefined()
    expect(text).toContain('-- The auth schema changes this version of Protobase needs.\n')
    expect(text.indexOf('-- The jobs schema this version of Protobase needs.\n')).toBeGreaterThan(text.indexOf('-- The auth schema changes this version of Protobase needs.\n'))
    expect((await readSnapshot(dir))!.endsAt.file).toBeUndefined()
    expect(text).toContain("-- pg-boss's tables at its schema version 45.\nSELECT pg_advisory_xact_lock")
    expect((await readSnapshot(dir))!.model.modules).toEqual({ jobs })
    expect((await withJobs(dir)).change).toBeUndefined()
    expect(await checkMigrations(dir, migrationsOf(dir), authOf(), { jobs: noInput })).toEqual([])
  })

  it('writes the functions again, as breaking older code, for a snapshot that has an older version of them', async () => {
    const dir = await newProject()
    await withJobs(dir)
    // The snapshot as an earlier version's file left it, with functions older than this version's code runs on.
    const snapshot = (await readSnapshot(dir))!
    const model = { ...snapshot.model, modules: { jobs: { lastStep: 1, replaceables: { functions: breakingVersion } } } }
    await writeSnapshot(dir, { ...snapshot, model, modelHash: modelHash(model) })
    const written = await withJobs(dir, () => 'second')
    const text = stepsText(written)!
    expect(written.change!.breaks).toEqual([`The jobs schema this version of Protobase needs: it replaces its functions at version ${breakingVersion} with version ${functionsVersion}, which the code before does not run on`])
    expect(text).not.toContain('CREATE TABLE')
  })

  it('keeps a module the config no longer needs', async () => {
    const dir = await newProject()
    await recordMigration({ projectDir: dir, dir: migrationsOf(dir), auth: authOf(), modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: () => 'first' })
    await withJobs(dir, () => 'second')
    expect((await recordMigration({ projectDir: dir, dir: migrationsOf(dir), auth: authOf(), modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: () => 'third' })).change).toBeUndefined()
    expect((await readSnapshot(dir))!.model.modules).toEqual({ jobs })
  })

  it('keeps a module only an earlier version had, and writes nothing for it', async () => {
    const dir = await newProject()
    await withJobs(dir)
    const snapshot = (await readSnapshot(dir))!
    const removed = { lastStep: 1, replaceables: { runner: 1 }, resources: { grants: { notes: { version: 1, digest: '0123456789abcdef', table: { name: 'notes' } } } } }
    const model = { ...snapshot.model, modules: { jobs, query: removed } }
    await writeSnapshot(dir, { ...snapshot, model, modelHash: modelHash(model) })
    expect((await withJobs(dir, () => 'second')).change).toBeUndefined()
    expect(await checkMigrations(dir, migrationsOf(dir), authOf(), { jobs: noInput })).toEqual([])
    expect((await readSnapshot(dir))!.model.modules).toEqual({ jobs, query: removed })
  })

  it('reports in check a module the snapshot does not record, naming baseline', async () => {
    const dir = await newProject()
    await recordMigration({ projectDir: dir, dir: migrationsOf(dir), auth: authOf(), modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: () => 'first' })
    expect(await checkMigrations(dir, migrationsOf(dir), authOf(), { jobs: noInput })).toEqual([
      'the migrations do not record the jobs schema: run `protobase migration`, or `protobase migration baseline` against the database where a migration of an earlier version made it',
    ])
  })
})
