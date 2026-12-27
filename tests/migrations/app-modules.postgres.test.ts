import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { createAdmin, configExports } from '@protobase/server'
import { projectResources } from '../../packages/cli/src/config/project-parts'
import { loadSourceConfig } from '../../packages/cli/src/config/source-config'
import { buildConfigBundle } from '../../packages/cli/src/build/config-bundle'
import { loadBundle } from '../../packages/cli/src/serve/load-bundle'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'
import { as, testAuthenticator } from '../../test-support/server'

const repo = path.resolve(import.meta.dirname, '../..')
const cli = path.join(repo, 'packages/cli/bin/protobase-source.mjs')
const packageName = 'fixture-modules'
const makeManifest = (id: string) => ({ id, package: packageName, export: id, version: '1.0.0', protobase: '*' })
const requirement = (id: string) => ({ module: id, package: packageName, range: '^1.0.0', reason: `The link references ${id}` })
const constructors = ['collections', 'entries', 'collection_entries']
const metadata = constructors.map((id) => ({
  ...makeManifest(id),
  ...(id === 'collection_entries' && { requirements: [requirement('collections'), requirement('entries')] }),
  ...(id === 'collections' && { links: [{ with: `${packageName}/entries`, link: `${packageName}/collection_entries`, group: 'catalog' }] }),
}))

const write = async (dir: string, file: string, text: string) => {
  const full = path.join(dir, file)
  await mkdir(path.dirname(full), { recursive: true })
  await writeFile(full, text)
}

const fixture = async (dir: string) => {
  const pkg = path.join(dir, 'node_modules', packageName)
  await write(dir, 'package.json', JSON.stringify({ type: 'module', dependencies: { '@protobase/config': '*', [packageName]: '1.0.0' } }))
  for (const dep of ['@protobase', 'zod']) await symlink(path.join(repo, 'node_modules', dep), path.join(dir, 'node_modules', dep), 'dir')
  await write(pkg, 'package.json', JSON.stringify({ name: packageName, version: '1.0.0', type: 'module', exports: './index.ts', protobaseModule: metadata.map((value) => ({ ...value, options: { type: 'object' } })) }))
  await write(pkg, 'index.ts', `${constructors.map((id) => `export { ${id} } from './modules/${id}/module'\nimport { ${id} } from './modules/${id}/module'`).join('\n')}
    const member = (choice, make) => choice === true ? make() : 'manifest' in choice ? choice : make(choice)
    export const catalog = ({ collections: left, entries: right }) => [
      ...(left ? [member(left, collections)] : []),
      ...(right ? [member(right, entries)] : []),
      ...(left && right ? [collection_entries()] : []),
    ]
  `)
  for (const manifest of metadata) {
    const { id } = manifest
    const source = `modules/${id}`
    await write(pkg, `${source}/module.ts`, `import { defineModule } from '@protobase/config'
import { z } from 'zod'
export const ${id} = /* @__PURE__ */ defineModule(import.meta.url, ${JSON.stringify(manifest)}, z.strictObject({ mode: z.enum(['classic', 'compact']).optional(), count: z.number().optional() }),
  ({ count }) => ({ migration: (_file, sql) => count === undefined ? sql : sql + '\\n-- count ' + count + '\\n' }),
)
`)
    if (id !== 'collection_entries') await write(pkg, `${source}/config/index.ts`, `import { f, resource } from '@protobase/schema'
export const rows = resource('${id}').table('${id}').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id)
`)
    const body = id === 'collection_entries'
      ? 'create table collection_entries (collection_id integer references collections, entry_id integer references entries);'
      : `create table ${id} (id integer primary key, title text not null);\ninsert into ${id} values (1, '${id}');`
    await write(pkg, `${source}/migrations/001_create.sql`, `-- protobase:additive\n${body}\n`)
  }
}

const appConfig = (imports: string, selection: string) => `import { defineConfig } from '@protobase/config'
import { ${imports} } from '${packageName}'
export default defineConfig({ auth: false, modules: [${selection}] })
`

type RunCommand = (...args: string[]) => Promise<string>

const withModuleProject = async (test: (dir: string, run: RunCommand) => Promise<void>) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-app-modules-'))
  try {
    await mkdir(path.join(dir, 'node_modules'))
    await fixture(dir)
    const run: RunCommand = async (...args) => (await promisify(execFile)(process.execPath, [cli, ...args], {
      cwd: dir, env: { ...process.env, DATABASE_URL: '' }, timeout: 30_000,
    })).stdout
    await test(dir, run)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const recordAndApply = async (run: RunCommand, databaseUrl: string) => {
  await run('migration')
  await run('migrate', databaseUrl)
}

const names = (dir: string) => readdir(path.join(dir, 'db/migrations'))
const currentSource = (dir: string) => loadSourceConfig(dir, { command: 'tool', readOnly: true, fresh: true })
const readResource = async (dir: string, database: PostgresDatabase, name: string, bundled = false) => {
  const file = path.join(dir, 'dist', 'bundle.mjs')
  if (bundled) await buildConfigBundle({ projectDir: dir, outFile: file })
  const config = await (bundled ? loadBundle(file) : currentSource(dir))
  const exported = configExports(await projectResources(config))
  const app = createAdmin({ ...exported, db: database.db, authenticate: testAuthenticator })
  return app.request(`/api/v1/${name}/1`, { headers: as(undefined) })
}

const groupConfig = appConfig('catalog', 'catalog({ collections: true, entries: true })')

describe.skipIf(!(await postgresTemplateReady('empty')))('app module lifecycle', { timeout: 60_000 }, () => {
  it('reports invalid options and missing dependencies before preparing the app', () => withModuleProject(async (dir, run) => {
    await write(dir, 'protobase.config.ts', appConfig('collections, entries', `collections({ mode: 'wide', misspelled: true }), entries({ count: 'several' })`))
    const doctor = await run('doctor', '--without-database').catch((error: { stderr: string }) => error.stderr)
    expect(doctor).toContain('fixture-modules/collections, option "mode": Choose "classic" or "compact".')
    expect(doctor).toContain('fixture-modules/collections, option "misspelled": Unknown option.')
    expect(doctor).toContain('fixture-modules/entries, option "count": Expected a value of type number.')
    await write(dir, 'protobase.config.ts', appConfig('collection_entries', 'collection_entries()'))
    for (const command of ['types', 'build', 'dev', 'migrate', 'migration', 'doctor']) {
      await expect(run(command, '--json')).rejects.toMatchObject({
        stderr: expect.stringContaining('"code":"module_requirements"'),
      })
    }
    expect((await readdir(dir)).sort()).toEqual(['node_modules', 'package.json', 'protobase.config.ts'])
  }))

  it('ejects source with missing dependencies and enables modules together', () => withModuleProject(async (dir, run) => {
    await write(dir, 'protobase.config.ts', appConfig('collection_entries', 'collection_entries()'))
    const appFile = path.join(dir, 'protobase.config.ts')
    const beforeEject = await readFile(appFile, 'utf8')
    const appWide = `node_modules/${packageName}/modules/collection_entries/audit/queue.ts`
    await write(dir, appWide, 'export default {}')
    await expect(run('module', 'eject', `${packageName}/collection_entries`, '--json')).rejects.toMatchObject({
      stderr: expect.stringContaining('put audit/queue.ts in the app'),
    })
    expect(await readFile(appFile, 'utf8')).toBe(beforeEject)
    expect(await readdir(dir)).not.toContain('modules')
    await rm(path.join(dir, appWide))

    const missing = await run('module', 'eject', `${packageName}/collection_entries`, '--json')
    expect(JSON.parse(missing)).toMatchObject({ action: 'eject', version: '1.0.0' })
    expect(await readdir(path.join(dir, 'modules', packageName, 'collection_entries', 'migrations'))).toEqual(['001_create.sql'])

    const empty = appConfig('catalog', '')
    await write(dir, 'protobase.config.ts', empty)
    const report = await run('module', 'add', `${packageName}/collection_entries`, '--json').catch(({ stderr }) => stderr)
    expect(JSON.parse(report)).toMatchObject({
      code: 'module_requirements',
      issues: [
        { dependency: `${packageName}/collections`, reason: 'The link references collections', steps: expect.arrayContaining([`Run protobase module add ${packageName}/collections.`]) },
        { dependency: `${packageName}/entries`, reason: 'The link references entries', steps: expect.arrayContaining([`Run protobase module add ${packageName}/entries.`]) },
      ],
    })
    expect(await readFile(path.join(dir, 'protobase.config.ts'), 'utf8')).toBe(empty)
    const disabled = JSON.parse(await run('module', 'list', '--json'))
    expect(disabled).toHaveLength(3)
    expect(disabled.every((module: { enabled: boolean }) => !module.enabled)).toBe(true)
    await run('module', 'add', ...constructors.map((name) => `${packageName}/${name}`))
    expect(JSON.parse(await run('module', 'list', '--json')).every((module: { enabled: boolean }) => module.enabled)).toBe(true)
  }))

  it.each(['collections', 'entries'])('records the group after installing %s first', (first) => withModuleProject(async (dir, run) => {
    const database = await openPostgresDatabase('empty')
    await write(dir, 'protobase.config.ts', appConfig('catalog', ''))
    await run('module', 'add', `${packageName}/${first}`)
    await recordAndApply(run, database.url)
    expect(await names(dir)).toHaveLength(1)
    expect(await (await readResource(dir, database, first, true)).json()).toMatchObject({ title: first })

    if (first === 'collections') {
      const numbered = path.join(dir, 'db/migrations', (await names(dir))[0]!)
      const retained = path.join(dir, 'retained.sql')
      await rename(numbered, retained)
      try {
        // Source migration checks can read the symlink, but it does not ship in the bundle.
        await symlink(retained, numbered)
        await expect(run('build', '--out', 'dist-missing-step')).rejects.toMatchObject({
          stderr: expect.stringContaining(`Module migrations have not been recorded: ${packageName}/collections/001_create.sql`),
        })
      } finally {
        await rm(numbered, { force: true })
        await rename(retained, numbered)
      }

      await write(dir, 'doctor_config/index.ts', `import { f, resource, view } from '@protobase/schema'
export const entries = resource('entries').table('entries').fields({
  id: f.integer(), missing_id: f.relation('missing'),
}).primaryKey((r) => r.id)
export const collectionsView = view('collections').list((r) => ({ columns: [r.id], filter: 'id =' }))
`)
      await expect(run('doctor', database.url, '--config', 'doctor_config')).rejects.toMatchObject({
        stdout: expect.stringMatching(/View "collections": the list's filter:[\s\S]*missing_id: points to resource "missing"[\s\S]*Checked 2 resources/),
      })
    }

    await write(dir, 'protobase.config.ts', groupConfig)
    await recordAndApply(run, database.url)
    expect(await names(dir)).toHaveLength(3)
    await database.exec('insert into collection_entries values (1, 1)')
    await expect(database.exec('insert into collection_entries values (2, 1)')).rejects.toThrow('foreign key')
    await expect(database.exec('insert into collection_entries values (1, 2)')).rejects.toThrow('foreign key')
  }))

  it('keeps recorded migrations and rows through ejection and withdrawal', () => withModuleProject(async (dir, run) => {
    const database = await openPostgresDatabase('empty')
    await write(dir, 'protobase.config.ts', groupConfig)
    await recordAndApply(run, database.url)
    await database.exec('insert into collection_entries values (1, 1)')

    const snapshot = await readFile(path.join(dir, 'protobase.snapshot.json'), 'utf8')
    const configBefore = await readFile(path.join(dir, 'protobase.config.ts'), 'utf8')
    await expect(run('module', 'configure', `${packageName}/entries`, '--options', '{"count":3}')).rejects.toMatchObject({
      stderr: expect.stringContaining('has changed since it was recorded'),
    })
    expect(await readFile(path.join(dir, 'protobase.config.ts'), 'utf8')).toBe(configBefore)
    await run('module', 'configure', `${packageName}/entries`, '--options', '{"mode":"compact"}')
    await run('module', 'eject', `${packageName}/entries`)
    expect((JSON.parse(await run('module', 'list', '--json')) as Array<{ id: string; options: unknown }>).find(({ id }) => id === 'entries')?.options)
      .toEqual({ mode: 'compact' })
    await run('module', 'configure', `${packageName}/entries`, '--options', '{"mode":"classic"}')
    expect((await readFile(path.join(dir, 'protobase.config.ts'), 'utf8'))).toContain('entries: pb_entries(')
    const copied = path.join(dir, 'modules', packageName, 'entries')
    const loaded = await currentSource(dir)
    expect(loaded.appModules?.map(({ manifest }) => manifest.id).sort()).toEqual([...constructors].sort())
    const resources = configExports(await projectResources(loaded)).resources.map((resource) => resource.toModel().name)
    expect(resources.sort()).toEqual(['collections', 'entries'])
    const sqlFile = path.join(copied, 'migrations/001_create.sql')
    const originalSql = await readFile(sqlFile, 'utf8')
    await writeFile(sqlFile, `${originalSql}select 1;\n`)
    await expect(run('migrate', database.url)).rejects.toMatchObject({ stderr: expect.stringContaining('has changed since it was recorded') })
    await writeFile(sqlFile, originalSql)
    const response = await readResource(dir, database, 'entries')
    expect(response.status, await response.text()).toBe(200)
    await recordAndApply(run, database.url)
    expect(await names(dir)).toHaveLength(3)
    expect(await readFile(path.join(dir, 'protobase.snapshot.json'), 'utf8')).toBe(snapshot)

    const beforeWithdrawal = await readFile(path.join(dir, 'protobase.config.ts'), 'utf8')
    await expect(run('module', 'remove', `${packageName}/entries`)).rejects.toMatchObject({
      stderr: expect.stringContaining(`Modules the proposed edit would disable: ${packageName}/entries, ${packageName}/collection_entries.`),
    })
    expect(await readFile(path.join(dir, 'protobase.config.ts'), 'utf8')).toBe(beforeWithdrawal)

    await write(dir, 'protobase.config.ts', appConfig('collections', 'collections()'))
    await recordAndApply(run, database.url)
    expect((await readResource(dir, database, 'entries')).status).toBe(404)
    expect((await readResource(dir, database, 'collections')).status).toBe(200)
    expect(await names(dir)).toHaveLength(3)
    expect((await sql`select * from collection_entries`.execute(database.db)).rows).toEqual([{ collection_id: 1, entry_id: 1 }])
    expect(await readFile(path.join(dir, 'protobase.snapshot.json'), 'utf8')).toBe(snapshot)
  }))
})

it.skipIf(!(await postgresTemplateReady('empty')))('installs auth and a module on a fresh database and reinstalls it after the drop', async () => {
  const database = await openPostgresDatabase('empty')
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-forgotten-module-'))
  const run = async (...args: string[]) => (await promisify(execFile)(process.execPath, [cli, ...args], {
    cwd: dir, env: { ...process.env, DATABASE_URL: '' }, timeout: 30_000,
  })).stdout
  const config = (selection: string) => `import { defineConfig } from '@protobase/config'
import { collections } from '${packageName}'
export default defineConfig(({ command }) => ({ url: 'http://localhost:9000', secret: 'module-fixture-secret-before-production', auth: {}, modules: [${selection}] }))
`
  const key = `${packageName}/collections`
  const snapshot = async () => JSON.parse(await readFile(path.join(dir, 'protobase.snapshot.json'), 'utf8')).decisions.appModules
  const apply = () => run('migrate', database.url)
  const install = async () => {
    await write(dir, 'protobase.config.ts', config("collections(command === 'serve' ? { count: 3 } : {})"))
    await run('migration')
    await apply()
    expect((await sql`select title from collections`.execute(database.db)).rows).toEqual([{ title: 'collections' }])
  }

  try {
    await mkdir(path.join(dir, 'node_modules'))
    await fixture(dir)
    await install()
    const auth = await sql<{ found: boolean }>`select to_regclass('auth."user"') is not null as found`.execute(database.db)
    expect(auth.rows).toEqual([{ found: true }])
    const bundle = path.join(dir, 'dist', 'options.mjs')
    await buildConfigBundle({ projectDir: dir, outFile: bundle })
    await expect(loadBundle(bundle)).rejects.toThrow(`Module ${key} renders different SQL for step 001_create.sql`)
    const first = await snapshot()
    expect(first).toEqual({ [key]: { version: '1.0.0' } })

    await write(dir, 'protobase.config.ts', config(''))
    const forget = () => run('migration', '--custom', 'drop_collections', '--forget-module', key)
    const interruptedForget = () => run('migration', '--custom', 'drop_collections', '--forget-module', key, '--record-config', '--after')
    const snapshotFile = path.join(dir, 'protobase.snapshot.json')
    const beforeDrop = await readFile(snapshotFile, 'utf8')
    await interruptedForget()
    const migrations = path.join(dir, 'db/migrations')
    const namedDrop = async () => (await readdir(migrations)).find((file) => file.endsWith('_drop_collections.sql'))!
    const abandoned = await namedDrop()
    const abandonedFile = path.join(migrations, abandoned)
    expect(await snapshot()).toEqual({})

    // Interrupt between the numbered write and both the companion and snapshot writes.
    await rm(abandonedFile.replace(/\.sql$/, '.after.sql'))
    await writeFile(snapshotFile, beforeDrop)
    const interrupted = await readdir(migrations)
    await expect(run('migration', 'check')).rejects.toMatchObject({ stdout: expect.stringContaining(`The migration ${abandoned} for ${key} was not finished.`) })
    await expect(run('migration')).rejects.toMatchObject({ stderr: expect.stringContaining(`The migration ${abandoned} for ${key} was not finished.`) })
    await expect(run('build', '--out', 'dist-unfinished')).rejects.toMatchObject({ stderr: expect.stringContaining(`The migration ${abandoned} for ${key} was not finished.`) })
    expect(await readdir(dir)).not.toContain('dist-unfinished')
    await expect(apply()).rejects.toMatchObject({ stderr: expect.stringContaining(`The migration ${abandoned} for ${key} was not finished.`) })
    const editable = `import { defineConfig } from '@protobase/config'\nexport default defineConfig({ auth: false, modules: [] })\n`
    await write(dir, 'protobase.config.ts', editable)
    await expect(run('module', 'add', key, '--json')).rejects.toMatchObject({ stderr: expect.stringContaining(`The migration ${abandoned} for ${key} was not finished.`) })
    expect(await readFile(path.join(dir, 'protobase.config.ts'), 'utf8')).toBe(editable)
    await write(dir, 'protobase.config.ts', config(''))
    await expect(interruptedForget()).rejects.toMatchObject({
      stderr: expect.stringContaining(`The migration ${abandoned} for ${key} was not finished. Save any statements you wrote, delete that file and its .after.sql companion if present, then run the command again.`),
    })
    expect(await readdir(migrations)).toEqual(interrupted)
    expect(await readFile(snapshotFile, 'utf8')).toBe(beforeDrop)
    await rm(abandonedFile)
    await forget()
    const drop = await namedDrop()
    const file = path.join(migrations, drop)
    const draft = await readFile(file, 'utf8')
    expect(draft).toContain(`-- protobase:forget-module ${key}`)
    expect(await snapshot()).toEqual({})
    await expect(forget()).rejects.toMatchObject({ stderr: expect.stringContaining(`Module ${key} already has a drop migration in ${drop}`) })

    await writeFile(file, draft.replace('-- Write its statements here,', 'drop table collections;\n-- Write its statements here,'))
    await apply()
    expect((await sql`select to_regclass('public.collections') as found`.execute(database.db)).rows).toEqual([{ found: null }])
    await install()
    expect(await snapshot()).toEqual({ [key]: { version: '1.0.0', installation: expect.any(String) } })
    const recorded = await sql<{ id: string }>`select id from migrations.history where id like 'app-module:%' order by number`.execute(database.db)
    expect(recorded.rows).toHaveLength(2)
    expect(new Set(recorded.rows.map(({ id }) => id)).size).toBe(2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 120_000)
