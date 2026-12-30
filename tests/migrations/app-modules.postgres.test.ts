import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { createAdmin } from '@protobase/server'
import { configExports } from '@protobase/server/config-exports'
import { projectResources } from '../../packages/cli/src/config/project-parts'
import { loadSourceConfig } from '../../packages/cli/src/config/source-config'
import { buildConfigBundle } from '../../packages/cli/src/build/config-bundle'
import { loadBundle } from '../../packages/cli/src/serve/load-bundle'
import { removeStoreSnapshot } from '../../packages/cli/src/supabase/store-snapshot'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'
import { as, json, testAuthenticator } from '../../test-support/server'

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
export const ${id} = /* @__PURE__ */ defineModule(import.meta.url, ${JSON.stringify(manifest)}, z.strictObject({
  mode: z.enum(['classic', 'compact']).optional(), count: z.number().optional(), notices: z.boolean().optional(),
}),
  ({ count, notices }) => ({
    migration: (_file, sql) => count === undefined ? sql : sql + '\\n-- count ' + count + '\\n',
    appSettings: notices ? [{ path: 'notifications', reason: 'Notices appear in the inbox', example: {}, option: 'notices' }] : [],
  }),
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
  const app = await createAdmin({ ...exported, db: database.db, authenticate: testAuthenticator })
  return app.request(`/api/v1/${name}/1`, { headers: as(undefined) })
}

const groupConfig = appConfig('catalog', 'catalog({ collections: true, entries: true })')

it('reports invalid options and unmet module requirements before preparing the app', () => withModuleProject(async (dir, run) => {
  await write(dir, 'protobase.config.ts', appConfig('collections, entries', `collections({ mode: 'wide', misspelled: true }), entries({ count: 'several' })`))
  const doctor = await run('doctor', '--without-database').catch((error: { stderr: string }) => error.stderr)
  expect(doctor).toContain('fixture-modules/collections, option "mode": Choose "classic" or "compact".')
  expect(doctor).toContain('fixture-modules/collections, option "misspelled": Unknown option.')
  expect(doctor).toContain('fixture-modules/entries, option "count": Expected a number.')
  await write(dir, 'protobase.config.ts', appConfig('collection_entries', 'collection_entries({ notices: true })'))
  for (const command of ['types', 'build', 'dev', 'migrate', 'migration', 'doctor']) {
    const report = await run(command, '--json').then(
      () => { throw new Error(`${command} succeeded with unmet module requirements`) },
      ({ stderr }: { stderr: string }) => stderr,
    )
    expect(JSON.parse(report)).toMatchObject({
      code: 'module_requirements',
      issues: [
        { kind: 'module', path: `${packageName}/collections` },
        { kind: 'module', path: `${packageName}/entries` },
        {
          kind: 'app_setting', module: `${packageName}/collection_entries`, path: 'notifications',
          reason: 'Notices appear in the inbox', needed: { enabled: true }, found: 'missing',
          steps: expect.arrayContaining([
            'Add or update notifications in protobase.config.ts with {"notifications":{}}. Keep the other settings.',
            `Set notices to false in the ${packageName}/collection_entries constructor in protobase.config.ts.`,
          ]),
        },
      ],
    })
  }
  expect((await readdir(dir)).sort()).toEqual(['node_modules', 'package.json', 'protobase.config.ts'])
}), 60_000)

describe.skipIf(!(await postgresTemplateReady('empty')))('app module lifecycle', { timeout: 60_000 }, () => {
  it('keeps installed defaults while recording and applying the next module release', () => withModuleProject(async (dir, run) => {
    const database = await openPostgresDatabase('empty')
    const key = `${packageName}/collections`
    const source = `node_modules/${packageName}/modules/collections`
    const snapshotFile = path.join(dir, 'protobase.snapshot.json')
    const snapshot = () => readFile(snapshotFile, 'utf8')
    const installConfig = appConfig('catalog', 'catalog({ collections: true })')
    const writeModule = (version: string, upgrade = false) => write(dir, `${source}/module.ts`, `
import { defineModule } from '@protobase/config'
import { z } from 'zod'
export const collections = defineModule(import.meta.url, ${JSON.stringify({ ...makeManifest('collections'), version })},
  z.object({
    layout: ${upgrade ? "z.enum(['grid', 'stack']).default('grid')" : "z.enum(['list', 'grid']).default('list')"},
    showDescription: z.boolean().default(${upgrade}),
    ${upgrade ? 'pageSize: z.number().int().min(1).max(10).default(8),' : 'legacyGrouping: z.boolean().default(true),'}
    privateKey: z.string().optional(),
  }), undefined, { layout: {}, showDescription: {}, ${upgrade ? 'pageSize: { existingDefault: 4 }' : 'legacyGrouping: {}'} })
`)
    await writeModule('1.0.0')
    await write(dir, 'protobase.config.ts', installConfig)
    expect(await run('migration')).toContain(`Recorded ${key} option "layout" as "list".`)
    await run('migrate', database.url)
    expect(JSON.parse(await snapshot()).decisions.appModules[key]).toEqual({
      version: '1.0.0', settings: { layout: 'list', showDescription: false, legacyGrouping: true },
    })

    await writeModule('2.0.0', true)
    const packageFile = `node_modules/${packageName}/package.json`
    const packageManifest = JSON.parse(await readFile(path.join(dir, packageFile), 'utf8'))
    await write(dir, packageFile, JSON.stringify({
      ...packageManifest,
      version: '2.0.0',
      protobaseModule: packageManifest.protobaseModule.map((value: object) => ({ ...value, version: '2.0.0' })),
    }))
    await write(dir, `${source}/migrations/002_description.sql`, '-- protobase:additive\nalter table collections add column description text;\n')
    const before = await snapshot()
    const retired = `Module ${key} has recorded layout = "list", which this version cannot use. Choose "grid" or "stack". Set "layout" in the module's constructor options in protobase.config.ts, then run protobase migration. To keep the old behavior, eject the module before upgrading.`
    const readers = [['migrate'], ['build'], ['doctor', '--without-database']]
    for (const command of [['migration'], ...readers]) {
      await expect(run(...command)).rejects.toMatchObject({ stderr: `error: Module options are invalid:\n  ${key}, option "layout": ${retired}\n` })
    }
    expect(JSON.parse(await run('module', 'list', '--json'))).toEqual(expect.arrayContaining([
      expect.objectContaining({ module: key, invalidOptions: [{ option: 'layout', message: retired }] }),
    ]))

    await run('module', 'configure', key, '--options', '{"layout":"grid"}')
    const pending = `Module settings need a migration: ${key}.layout, ${key}.legacyGrouping, ${key}.pageSize. Run protobase migration and commit protobase.snapshot.json.`
    for (const command of readers) {
      await expect(run(...command)).rejects.toMatchObject({ stderr: `error: ${pending}\n` })
    }
    expect(await snapshot()).toBe(before)
    const generated = await run('migration')
    expect(generated).toContain(`Replaced retired ${key} option "layout" with "grid" from the app config.`)
    expect(generated).toContain(`Removed recorded option "legacyGrouping" from ${key}.`)
    expect(generated).toContain(`Recorded ${key} option "pageSize" as 4.`)
    expect(generated).toContain('set "showDescription" to true')
    await run('migrate', database.url)
    expect((await sql`select description from collections`.execute(database.db)).rows).toEqual([{ description: null }])
    const updated = await snapshot()
    const settings = { layout: 'grid', showDescription: false, pageSize: 4 }
    expect(JSON.parse(updated).decisions.appModules[key]).toEqual({ version: '2.0.0', settings })

    await write(dir, 'protobase.config.ts', appConfig('catalog', 'catalog({ collections: false })'))
    await run('migration')
    expect(await snapshot()).toBe(updated)
    await write(dir, 'protobase.config.ts', installConfig)
    expect(JSON.parse(await run('module', 'list', '--json'))).toEqual(expect.arrayContaining([
      expect.objectContaining({ module: key, enabled: true, options: settings }),
    ]))
    await run('module', 'eject', key)
    const [copy] = (await currentSource(dir)).appModules ?? []
    expect(copy?.entry).toContain(`/modules/${key}/module.ts`)
    expect(copy?.configuredOptions).toEqual({})
    expect(copy?.options).toEqual(settings)
    const bundle = path.join(dir, 'dist', 'kept-settings.mjs')
    await buildConfigBundle({ projectDir: dir, outFile: bundle })
    expect((await loadBundle(bundle)).appModules?.[0]?.options).toEqual(settings)

    const versionOnly = JSON.parse(updated)
    versionOnly.decisions.appModules[key].version = '1.0.0'
    await writeFile(snapshotFile, JSON.stringify(versionOnly))
    await run('migrate', '--plan', database.url)

    // The import applies numbered SQL while the framework model is being replaced.
    const configFile = path.join(dir, 'protobase.config.ts')
    const withAuth = (await readFile(configFile, 'utf8')).replace('auth: false',
      "url: 'http://localhost:9000', secret: 'module-import-fixture-secret-before-production', auth: {}")
    await writeFile(configFile, withAuth)
    await run('migration')
    await removeStoreSnapshot(dir, path.join(dir, 'db/migrations'))
    await write(dir, 'supabase-import/import.json', '{}')
    await write(dir, 'supabase-import/data.sql', '')
    await write(dir, 'db/migrations/099_imported_schema.sql', '-- protobase:additive\ncreate table imported_records (id integer primary key);\n')
    await run('migrate', database.url)
    expect((await sql`select to_regclass('public.imported_records')::text as name`.execute(database.db)).rows).toEqual([{ name: 'imported_records' }])
    expect(JSON.parse(await snapshot()).decisions.appModules[key].settings).toEqual(settings)
  }), 120_000)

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

  it('serves fields and a record action from enabled extensions and keeps both resources on withdrawal', () => withModuleProject(async (dir, run) => {
    const authenticated = (source: string) => source.replace('auth: false', "auth: { organizations: { enabled: false } }, url: 'http://localhost:9000', secret: 'resource-extensions-fixture-secret'")
    const database = await openPostgresDatabase('empty')
    const moduleFile = (name: string, file: string) => `node_modules/${packageName}/modules/${name}/${file}`
    await write(dir, moduleFile('collections', 'config/index.ts'), `import { f, resource, view } from '@protobase/schema'
export const collections = resource('collections').table('collections')
  .fields({ id: f.integer().filterable().readOnly(), title: f.text() }).primaryKey((r) => r.id)
  .access({ read: () => 'id = 1' })
export const collectionsView = view('collections').names({ singular: 'Collection', plural: 'Collections' })
`)
    await write(dir, moduleFile('entries', 'config/index.ts'), `import { f, resource, view } from '@protobase/schema'
export const entries = resource('entries').table('entries')
  .fields({ id: f.integer().readOnly().dbDefault(), title: f.text() }).primaryKey((r) => r.id)
  .access({ create: (ctx) => ctx.user?.roles?.includes('admin') ?? false })
export const entriesView = view('entries').names({ singular: 'Entry', plural: 'Entries' })
`)
    await write(dir, moduleFile('entries', 'migrations/001_create.sql'), `-- protobase:additive
create table entries (id integer generated always as identity primary key, title text not null);
`)
    await write(dir, moduleFile('collection_entries', 'migrations/001_create.sql'), `-- protobase:additive
alter table entries add column collection_id integer references collections;
create index entries_collection_id on entries (collection_id);
`)
    await write(dir, moduleFile('collection_entries', 'config/index.ts'), `import { extendResource, f, l } from '@protobase/schema'
export const entryCollection = extendResource('entries', {
  fields: { collection_id: f.relation('collections').filterable().optional() },
  fieldViews: (field) => [field('collection_id').label('Collection')],
})
export const collectionEntries = extendResource('collections', {
  actions: (a) => [a.create('make_entry', { label: 'Make entry', resource: 'entries', values: { title: '{{title}}', collection_id: '{{id}}' } })],
  layout: () => [l.related('Entries', { resource: 'entries', field: 'collection_id', columns: ['title'] })],
})
`)
    await write(dir, 'config/index.ts', `import { extendResource, f, l } from '@protobase/schema'
export const entryReference = extendResource('entries', {
  fields: { purchase_reference: f.text().optional() },
  fieldViews: (field) => [field('purchase_reference').label('Purchase reference')],
  layout: (field) => [l.section('Purchasing', [field('purchase_reference')])],
})
`)
    await write(dir, 'protobase.config.ts', authenticated(groupConfig))
    await run('migration')
    await run('migration', '--custom', 'purchase_reference')
    const appSql = (await names(dir)).find((file) => file.endsWith('_purchase_reference.sql'))!
    const appMigration = path.join('db/migrations', appSql)
    await write(dir, appMigration, (await readFile(path.join(dir, appMigration), 'utf8')) + '\nalter table entries add column purchase_reference text;\n')
    await run('migrate', database.url)
    expect(await run('doctor', database.url)).toContain('Checked 2 resources')
    const bundle = path.join(dir, 'dist', 'bundle.mjs')
    await buildConfigBundle({ projectDir: dir, outFile: bundle })
    const serve = async (config: Awaited<ReturnType<typeof loadBundle>>) => createAdmin({
      ...configExports(await projectResources(config)), db: database.db, authenticate: testAuthenticator,
    })
    const app = await serve(await loadBundle(bundle))
    const headers = as(undefined)
    const collection = '/api/v1/collections/1'
    const makeEntry = json({ action: 'make_entry' }, headers)
    const metadata = await (await app.request('/api/meta', { headers })).json()
    expect(metadata.views).toEqual(expect.arrayContaining([
      expect.objectContaining({ resource: 'collections', defaultLayout: true, layout: [expect.objectContaining({ title: 'Entries', field: 'collection_id' })] }),
      expect.objectContaining({ resource: 'entries', fields: expect.objectContaining({ purchase_reference: expect.objectContaining({ label: 'Purchase reference' }) }), layout: [expect.objectContaining({ fields: ['purchase_reference'] })] }),
    ]))
    expect((await app.request(`${collection}:create`, json({ action: 'make_entry' }, as(undefined, 'reader')))).status).toBe(403)
    await database.exec("insert into collections values (2, 'Hidden collection')")
    expect((await app.request('/api/v1/collections/2:create', makeEntry)).status).toBe(404)

    const created = await app.request(`${collection}:create`, makeEntry)
    expect(created.status).toBe(201)
    expect(await created.json()).toMatchObject({ title: 'collections', collection_id: 1, purchase_reference: null })
    const entry = created.headers.get('location')!
    const updated = await app.request(entry, {
      ...json({ purchase_reference: 'PO-44' }, { ...headers, 'if-match': created.headers.get('etag')! }), method: 'PATCH',
    })
    expect(updated.status).toBe(200)
    expect(await (await app.request(entry, { headers })).json()).toMatchObject({ collection_id: 1, purchase_reference: 'PO-44' })
    const listed = await app.request(`${collection}/entries`, { headers })
    expect(listed.status).toBe(200)
    expect(await listed.json()).toMatchObject({ items: [expect.objectContaining({ purchase_reference: 'PO-44' })] })

    await write(dir, 'protobase.config.ts', authenticated(appConfig('collections, entries', 'collections(), entries()')))
    expect(await run('doctor', database.url)).toContain('Checked 2 resources')
    const unlinked = await serve(await currentSource(dir))
    const { etag: _etag, permissions: _permissions, ...unlinkedRecord } = await (await unlinked.request(entry, { headers })).json()
    expect(unlinkedRecord).toEqual({ id: 1, title: 'collections', purchase_reference: 'PO-44' })
    expect((await unlinked.request(collection, { headers })).status).toBe(200)
    const unlinkedMeta = await (await unlinked.request('/api/meta', { headers })).json()
    expect(unlinkedMeta.views.find((view: { resource: string }) => view.resource === 'collections')).toMatchObject({ actions: [], layout: [] })
    expect((await unlinked.request(`${collection}:create`, makeEntry)).status).toBe(404)
    expect((await unlinked.request('/api/v1/entries', json({ title: 'Standalone entry' }, headers))).status).toBe(201)
    const stored = await sql`select collection_id from entries order by id`.execute(database.db)
    expect(stored.rows).toEqual([{ collection_id: 1 }, { collection_id: null }])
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
    expect(first).toEqual({ [key]: { version: '1.0.0', settings: {} } })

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
    expect(await snapshot()).toEqual({ [key]: { version: '1.0.0', installation: expect.any(String), settings: {} } })
    const recorded = await sql<{ id: string }>`select id from migrations.history where id like 'app-module:%' order by number`.execute(database.db)
    expect(recorded.rows).toHaveLength(2)
    expect(new Set(recorded.rows.map(({ id }) => id)).size).toBe(2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 120_000)
