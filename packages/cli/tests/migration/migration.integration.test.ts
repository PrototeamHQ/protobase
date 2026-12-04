import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { servedConfig } from '../support/served-config'
import { migrationProject } from '../../src/migration/migration-project'
import { migrationParts } from '../../src/migration/parts'
import { signInGuide } from '../../src/migration/summary'
import { runMigration, type Section } from '../../src/migration/snapshot/run-migration'
import { trialContractions } from '../../src/migration/older-code/trial'
import { protobaseVersion } from '../../src/version/version'
import { schemaModules } from '@protobase/server/internal'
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

// The rest run what the command runs, in process: the file it writes for a config into the project's migrations, by
// name, none when the database is current.
const migrationFor = async (config: Parameters<typeof servedConfig>[0]) => {
  const project = await migrationProject(servedConfig(config), databaseUrl)
  try {
    const database = { url: databaseUrl, parts: migrationParts(project), contractions: (sections: readonly Section[]) => trialContractions(databaseUrl, sections), readModule: (id: keyof typeof schemaModules, input: Parameters<(typeof schemaModules)[typeof id]['read']>[1]) => schemaModules[id].read(project.db, input) }
    const file = await runMigration({ projectDir, dir: path.join(projectDir, 'db/migrations'), auth: undefined, modules: project.modules, database, protobaseVersion, newId: randomUUID })
    return file ? [path.basename(file)] : []
  } finally {
    await project.close()
  }
}

// Applies the files not applied yet, in one transaction, as a project's migrate step does.
const applied = new Set<string>()
const applyAll = async () => {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  const dir = path.join(projectDir, 'db/migrations')
  const pending = (await readdir(dir)).sort().filter((file) => !applied.has(file))
  await sql.begin(async (tx) => {
    for (const file of pending) await tx.unsafe(await readFile(path.join(dir, file), 'utf8'))
  })
  for (const file of pending) applied.add(file)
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
    expect([first.status, first.stdout, first.stderr]).toEqual([0, `wrote db/migrations/001_jobs.sql and protobase.snapshot.json\napply it with the project's migrations\n${noSignIn}`, ''])
    const written = await readFile(path.join(projectDir, 'db/migrations/001_jobs.sql'), 'utf8')
    expect(written).toMatch(/^-- protobase:id [0-9a-f-]{36}\n/)
    expect(written).toContain('\n-- The jobs schema this version of Protobase needs.\n')
    await applyAll()
    expect((await migration()).stdout).toBe(`the migrations make what the config needs; nothing to write\n${noSignIn}`)
  }, 60_000)

  it('writes the change capture of resources with events as the next migration, then nothing once applied', async () => {
    expect(await migrationFor({ config: { notes: notes().events((e) => e.crud()) } })).toEqual(['002_changes.sql'])
    await applyAll()
    expect(await migrationFor({ config: { notes: notes().events((e) => e.crud()) } })).toEqual([])

    const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
    await sql`insert into notes (body) values ('captured')`
    expect(await sql`select resource, op, new from changes.outbox`).toEqual([{ resource: 'notes', op: 'INSERT', new: { id: 1, body: 'captured' } }])
    await sql.end()
  })

  it('drops the triggers once no resource has events in a file that breaks older code, which still captures with them', async () => {
    const snapshotBefore = await readFile(path.join(projectDir, 'protobase.snapshot.json'), 'utf8')
    const [file] = await migrationFor({ config: { notes: notes() } })
    const text = await readFile(path.join(projectDir, 'db/migrations', file!), 'utf8')
    expect(text).toContain('\n-- protobase:breaks-older-code\n')
    expect(text).toContain("-- The change capture the resources' events and history need: it drops its triggers of notes, which the code before still runs with.\n")
    expect(text).toContain('drop trigger if exists "notes_changes" on "notes";')
    await rm(path.join(projectDir, 'db/migrations', file!))
    await writeFile(path.join(projectDir, 'protobase.snapshot.json'), snapshotBefore)
  })

  it('refuses a part that would take from older code what it reads, writing nothing', async () => {
    const rename = { name: 'computed', title: 'A rename', sql: async () => 'alter table notes rename column body to text;' }
    const database = { url: databaseUrl, parts: [rename], contractions: (sections: readonly Section[]) => trialContractions(databaseUrl, sections), readModule: async () => undefined }
    await expect(runMigration({ projectDir, dir: path.join(projectDir, 'db/migrations'), auth: undefined, modules: {}, database, protobaseVersion, newId: randomUUID })).rejects.toThrow(
      'computed drops or renames column public.notes.body, adds the required column public.notes.text without a default. To make it anyway, write it by hand with `protobase migration --custom <name>`',
    )
  })

  it('writes the webhooks schema for a config with webhooks in a file of its own', async () => {
    const config = { webhooks: {}, config: { notes: notes().events((e) => e.crud()) } }
    expect(await migrationFor(config)).toEqual(['003_webhooks.sql'])
    await applyAll()
    expect(await migrationFor(config)).toEqual([])
  })

  it("writes the role of the built-in assistant's read-only queries and the schema of its conversations, then nothing once applied", async () => {
    const config = { webhooks: {}, config: { notes: notes().events((e) => e.crud()) }, assistant: { apiKey: 'test-key' } }
    expect(await migrationFor(config)).toEqual(['004_query_assistant.sql'])
    await applyAll()
    expect(await migrationFor(config)).toEqual([])
  })
})
