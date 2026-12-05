import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { servedConfig } from '../support/served-config'
import { migrationProject } from '../../src/migration/migration-project'
import { migrationParts } from '../../src/migration/parts'
import { signInGuide } from '../../src/migration/summary'
import { applyMigrations } from '../../src/migration/apply-migrations'
import type { Section } from '../../src/migration/snapshot/framework-change'
import { runMigration } from '../../src/migration/snapshot/run-migration'
import { readSnapshot } from '../../src/migration/snapshot/snapshot-file'
import { trialContractions } from '../../src/migration/older-code/trial'
import { protobaseVersion } from '../../src/version/version'
import { schemaModules, type ModuleTargets } from '@protobase/server/internal'
import { bin, root, run } from '../support/auth-project'
import { databaseReachable, testDatabaseUrl } from '../support/database'
import { withDatabase } from '../support/serve-process'

const url = testDatabaseUrl()
const reachable = await databaseReachable(url)
const suffix = randomBytes(4).toString('hex')
const database = `protobase_migration_${suffix}`
// Inside tests/apps/erp, so the project resolves the same packages.
const projectDir = path.join(root, 'tests/apps/erp', `.cli-test-${suffix}`)
const databaseUrl = withDatabase(url, database)
const maintenance = () => postgres(withDatabase(url, 'postgres'), { max: 1, onnotice: () => {} })

// The command itself, once: a fresh CLI process, about a second on Node through tsx and several on a busy CI runner, so
// the test that runs it gets 60s.
const migration = () => run([bin, 'migration'], projectDir, { DATABASE_URL: databaseUrl })

const notes = () => resource('notes').table('notes').fields({ id: f.integer().readOnly(), body: f.text() }).primaryKey((r) => r.id)

// `protobase migrate`, a fresh CLI process too, which applies the framework's steps the snapshot records.
const migrate = () => run([bin, 'migrate'], projectDir, { DATABASE_URL: databaseUrl })

// The rest run what the commands run, in process: the parts of the framework's schema `protobase migration` records in
// the snapshot for a config, by name, none when the snapshot is current; and the schema modules it compared, which
// `applyAll` brings the database to.
let modules: ModuleTargets = {}
const migrationFor = async (config: Parameters<typeof servedConfig>[0]) => {
  const project = await migrationProject(servedConfig(config), databaseUrl)
  try {
    const database = { url: databaseUrl, parts: migrationParts(project), contractions: (sections: readonly Section[]) => trialContractions(databaseUrl, sections), readModule: (id: keyof typeof schemaModules, input: Parameters<(typeof schemaModules)[typeof id]['read']>[1]) => schemaModules[id].read(project.db, input) }
    const { change } = await runMigration({ projectDir, dir: path.join(projectDir, 'db/migrations'), auth: undefined, modules: project.modules, database, protobaseVersion, newId: randomUUID })
    modules = project.modules
    return change ? [...new Set([...change.tables, ...change.objects].map(({ name }) => name))] : []
  } finally {
    await project.close()
  }
}

// Applies what the snapshot records, as `protobase migrate` does.
const applyAll = async () => {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  await applyMigrations(sql, path.join(projectDir, 'db/migrations'), () => {}, { framework: { target: { snapshot: await readSnapshot(projectDir), auth: undefined, modules }, protobaseVersion } })
  await sql.end()
}

describe.skipIf(!reachable)('protobase migration', () => {
  beforeAll(async () => {
    const sql = maintenance()
    await sql.unsafe(`create database ${database}`)
    await sql.end()
    const db = postgres(databaseUrl, { max: 1, onnotice: () => {} })
    await db.unsafe('create table notes (id integer generated always as identity primary key, body text not null)')
    await db.end()
    await mkdir(projectDir, { recursive: true })
  })

  afterAll(async () => {
    await rm(projectDir, { recursive: true, force: true })
    // Roles belong to the whole server, so the assistant's query role goes with the database.
    const db = postgres(databaseUrl, { max: 1, onnotice: () => {} })
    await db.unsafe(`do $$ declare query_role text := left(current_database(), 57) || '_query'; begin
      if exists (select from pg_roles where rolname = query_role) then execute format('drop owned by %I', query_role); execute format('drop role %I', query_role); end if; end $$`)
    await db.end()
    const sql = maintenance()
    await sql.unsafe(`drop database if exists ${database} with (force)`)
    await sql.end()
  })

  it('writes the jobs schema for a config with jobs, then nothing once applied', async () => {
    // Sign-in off, a declared job and its run, and a resource of the convention's config/.
    await writeFile(path.join(projectDir, 'protobase.config.ts'), `export default { auth: false, jobs: { 'prune-notes': {} } }\n`)
    await mkdir(path.join(projectDir, 'config'), { recursive: true })
    await mkdir(path.join(projectDir, 'jobs'), { recursive: true })
    await writeFile(path.join(projectDir, 'config/index.ts'), `import { f, resource } from '@protobase/schema'
export const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), body: f.text() }).primaryKey((r) => r.id)
`)
    await writeFile(path.join(projectDir, 'jobs/prune-notes.ts'), 'export default () => {}\n')
    const first = await migration()
    // With sign-in off, the command says so rather than leave it to "up to date".
    const noSignIn = `sign-in is off, so nothing was written for it: see ${signInGuide}\n`
    expect([first.status, first.stdout, first.stderr]).toEqual([0, `wrote protobase.snapshot.json: \`protobase migrate\` applies the framework's own steps it records\n${noSignIn}`, ''])
    expect(await readSnapshot(projectDir)).toMatchObject({ model: { modules: { jobs: { lastStep: 1 } } } })
    const migrated = await migrate()
    expect([migrated.status, migrated.stdout, migrated.stderr]).toEqual([0, "applying the framework's steps (jobs)\napplying the framework's record\napplied the framework's steps\n", ''])
    expect((await migration()).stdout).toBe(`protobase.snapshot.json and the migrations make what the config needs; nothing to write\n${noSignIn}`)
    expect((await migrate()).stdout).toBe('the database is up to date\n')
  }, 60_000)

  it('records the change capture of resources with events, then nothing once applied', async () => {
    expect(await migrationFor({ config: { notes: notes().events((e) => e.crud()) } })).toEqual(['changes'])
    await applyAll()
    expect(await migrationFor({ config: { notes: notes().events((e) => e.crud()) } })).toEqual([])

    const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
    await sql`insert into notes (body) values ('captured')`
    expect(await sql`select resource, op, new from changes.outbox`).toEqual([{ resource: 'notes', op: 'INSERT', new: { id: 1, body: 'captured' } }])
    await sql.end()
  })

  it('drops the triggers once no resource has events, which breaks older code, which still captures with them', async () => {
    const snapshotBefore = await readFile(path.join(projectDir, 'protobase.snapshot.json'), 'utf8')
    const project = await migrationProject(servedConfig({ config: { notes: notes() } }), databaseUrl)
    const { change } = await runMigration({ projectDir, dir: path.join(projectDir, 'db/migrations'), auth: undefined, modules: project.modules, database: undefined, protobaseVersion, newId: randomUUID })
    await project.close()
    expect(change!.breaks).toContain("The change capture the resources' events and history need: it drops its triggers of notes, which the code before still runs with")
    expect(change!.tables.map(({ text }) => text).join('')).toContain('drop trigger if exists "notes_changes" on "notes";')
    await writeFile(path.join(projectDir, 'protobase.snapshot.json'), snapshotBefore)
  })

  it('refuses a part that would take from older code what it reads, writing nothing', async () => {
    const rename = { name: 'computed', title: 'A rename', sql: async () => 'alter table notes rename column body to text;' }
    const database = { url: databaseUrl, parts: [rename], contractions: (sections: readonly Section[]) => trialContractions(databaseUrl, sections), readModule: async () => undefined }
    await expect(runMigration({ projectDir, dir: path.join(projectDir, 'db/migrations'), auth: undefined, modules: {}, database, protobaseVersion, newId: randomUUID })).rejects.toThrow(
      'computed drops or renames column public.notes.body, adds the required column public.notes.text without a default. To make it anyway, write it by hand with `protobase migration --custom <name>`',
    )
  })

  it('records the webhooks schema for a config with webhooks', async () => {
    const config = { webhooks: {}, config: { notes: notes().events((e) => e.crud()) } }
    expect(await migrationFor(config)).toEqual(['webhooks'])
    await applyAll()
    expect(await migrationFor(config)).toEqual([])
  })

  it("records the role of the built-in assistant's read-only queries and the schema of its conversations, then nothing once applied", async () => {
    const config = { webhooks: {}, config: { notes: notes().events((e) => e.crud()) }, assistant: { apiKey: 'test-key' } }
    expect(await migrationFor(config)).toEqual(['query', 'assistant'])
    await applyAll()
    expect(await migrationFor(config)).toEqual([])
  })
})
