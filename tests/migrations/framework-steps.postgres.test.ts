import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import postgres from 'postgres'
import { afterEach, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { neededModules } from '@protobase/server'
import { applyMigrations } from '../../packages/cli/src/migration/apply-migrations'
import { planMigrations } from '../../packages/cli/src/migration/plan-migrations'
import { noSnapshot, snapshotBehind } from '../../packages/cli/src/migration/framework/framework-steps'
import { earlierMigrate } from '../../packages/cli/src/migration/snapshot/earlier-fixture'
import { authOf, counterIds, testOrganizations } from '../../packages/cli/src/migration/snapshot/project-fixture'
import { runMigration } from '../../packages/cli/src/migration/snapshot/run-migration'
import { readSnapshot, writeSnapshot } from '../../packages/cli/src/migration/snapshot/snapshot-file'
import { recordBlock } from '../../packages/cli/src/migration/record/record-block'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'

// `protobase migrate` applies the framework's own steps that the project's snapshot records, around the app's own
// migrations: on a fresh database, on one an earlier Protobase migrated with the files it wrote then, and beside an
// app migration that has the number of one of those files.

const auth = authOf()
const lines = resource('lines').table('lines').fields({ id: f.integer(), order_id: f.relation('orders') }).primaryKey((r) => r.id)
const orders = resource('orders').table('orders').fields({ id: f.integer(), count: f.integer().rollup({ from: 'lines', via: 'order_id', fn: 'count' }) }).primaryKey((r) => r.id)
// The rollup's trigger goes on the app's own tables.
const modules = neededModules({ models: [orders.toModel(), lines.toModel()], views: [], jobs: [], signIn: true })

// The app's tables, the first pointing at the users the framework's steps make.
const ordersSql = 'create table orders (id integer primary key, owner text references auth."user" (id));\ncreate table lines (id integer primary key, order_id integer references orders (id));\n'

const dirs: string[] = []
const databases: PostgresDatabase[] = []

describe.skipIf(!(await postgresTemplateReady('empty')))("the framework's steps protobase migrate applies", { timeout: 120_000 }, () => {
  afterEach(async () => {
    await Promise.all(databases.splice(0).map((database) => database.close()))
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
  })

  const project = async (migrations: Record<string, string>) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'protobase-framework-steps-'))
    dirs.push(dir)
    await mkdir(path.join(dir, 'db/migrations'), { recursive: true })
    for (const [name, text] of Object.entries(migrations)) await writeFile(path.join(dir, 'db/migrations', name), text)
    return dir
  }

  const database = async () => {
    const opened = await openPostgresDatabase('empty')
    databases.push(opened)
    return opened
  }

  // `protobase migrate` on `url`: the project's files, and the framework's steps its snapshot records for `framework`;
  // with `null`, the files alone, as the migrate of a Protobase before it applied its own steps.
  const migrate = async (url: string, projectDir: string, framework: { modules: typeof modules; auth?: typeof auth } | null = { modules }) => {
    const output: string[] = []
    const client = postgres(url, { max: 1, onnotice: () => {} })
    const target = framework && { snapshot: await readSnapshot(projectDir), auth: framework.auth ?? auth, modules: framework.modules }
    await applyMigrations(client, path.join(projectDir, 'db/migrations'), (text) => output.push(text.trimEnd()), { ...(target && { framework: { target, protobaseVersion: '1.0.0' } }) }).finally(() => client.end())
    return output
  }

  const query = async <T extends object>(url: string, text: string) => {
    const client = postgres(url, { max: 1, onnotice: () => {} })
    return [...(await client.unsafe<T[]>(text).finally(() => client.end()))]
  }

  // Each step of the auth store applied once: none recorded twice.
  const stepsTwice = (url: string) => query<{ module: string }>(url, 'select module, step, target from auth.auth_steps group by module, step, target having count(*) > 1')
  const stepCount = async (url: string) => (await query<{ count: number }>(url, 'select count(*)::int as count from auth.auth_steps'))[0]!.count
  const rollupTrigger = async (url: string) => (await query<{ found: boolean }>(url, "select exists (select from pg_trigger where tgname = 'orders_count_rollup') as found"))[0]!.found
  const newestRecord = async (url: string) => (await query<{ id: string }>(url, 'select id from migrations.history order by applied_at desc limit 1'))[0]!.id

  it('plans them without running any of their statements, not even to try what they take from older code', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    const { url } = await database()
    const output: string[] = []
    const client = postgres(url, { max: 1, onnotice: () => {} })
    const contractions = () => Promise.reject(new Error('the plan ran the trial'))
    const target = { snapshot: await readSnapshot(dir), auth, modules, contractions }
    await planMigrations(client, path.join(dir, 'db/migrations'), (text) => output.push(text), { target, protobaseVersion: '1.0.0' }).finally(() => client.end())
    expect(output.at(-1)).toBe("1 migrations and the framework's steps to apply; nothing was applied\n")
    expect(await query(url, "select from information_schema.schemata where schema_name in ('auth', 'migrations')")).toEqual([])
  })

  it("applies them once on a fresh database: the tables before the app's migrations, the objects on its tables after", async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    const { url } = await database()

    const output = await migrate(url, dir)
    expect(output.filter((line) => line.startsWith('applying'))).toEqual([
      "applying the framework's steps (auth, computed, limits)",
      'applying 001_orders.sql',
      "applying the framework's objects on the app's tables (computed)",
    ])
    expect(await stepsTwice(url)).toEqual([])
    expect(await rollupTrigger(url)).toBe(true)
    expect(await newestRecord(url)).toBe((await readSnapshot(dir))!.endsAt.id)
    expect(await migrate(url, dir)).toEqual(['the database is up to date'])
  })

  it('refuses, applying nothing of them, a snapshot that does not record what the config needs', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    const { url } = await database()
    await expect(migrate(url, dir)).rejects.toThrow(snapshotBehind)
    expect(await query(url, "select from pg_namespace where nspname = 'auth'")).toEqual([])
  })

  it("goes on from the framework's tables when a run stopped before their objects, applying nothing twice", async () => {
    // The app's own migration with an .after.sql, whose batch commits the framework's tables, then fails until `go` holds a row.
    const after = "-- protobase:id own\nselect 1;\n"
    const dir = await project({ '001_orders.sql': ordersSql, '002_wait.sql': `${after}${recordBlock({ id: 'own', number: 2, name: '002_wait', protobaseVersion: '1.0.0', model: 'inherited', additive: true, completed: false }, null)}`, '002_wait.after.sql': 'select 1 / (select count(*) from go);\n' })
    await runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: () => 'change' })
    const { url } = await database()
    await query(url, 'create table go (id int)')
    await expect(migrate(url, dir)).rejects.toThrow('division by zero')
    expect(await newestRecord(url)).toBe('own')
    expect(await query(url, "select id from migrations.history where id like 'change%' order by id")).toEqual([{ id: 'change:tables' }])

    await query(url, 'insert into go values (1)')
    expect((await migrate(url, dir)).filter((line) => line.startsWith('applying'))).toEqual(["applying the framework's objects on the app's tables (computed)"])
    expect(await stepsTwice(url)).toEqual([])
    expect(await rollupTrigger(url)).toBe(true)
    expect(await newestRecord(url)).toBe('change')
  })

  it('refuses a snapshot that lacks what the config needs even when the database has it already', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    const { url } = await database()
    await migrate(url, dir)
    const snapshot = (await readSnapshot(dir))!
    const { computed: _, ...rest } = snapshot.model.modules!
    await writeSnapshot(dir, { ...snapshot, model: { ...snapshot.model, modules: rest } })
    await expect(migrate(url, dir)).rejects.toThrow(snapshotBehind)
  })

  it('keeps a module the config no longer needs as a fresh database makes it, without the objects the snapshot kept of it', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    // The rollup gone: the snapshot keeps the module, with the column its rollup added, which a fresh database never had.
    await runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: () => 'retired' })
    expect((await readSnapshot(dir))!.model.modules?.computed?.resources).toBeDefined()
    const { url } = await database()

    await migrate(url, dir, { modules: {} })
    expect(await newestRecord(url)).toBe('retired')
    expect(await migrate(url, dir, { modules: {} })).toEqual(['the database is up to date'])
  })

  it('makes a fresh database without the triggers the snapshot keeps for older code of a resource no longer captured, and records it so', async () => {
    const sales = resource('sales').table('sales').fields({ id: f.integer(), status: f.text() }).primaryKey((r) => r.id)
    const refunds = resource('refunds').table('refunds').fields({ id: f.integer(), total: f.integer() }).primaryKey((r) => r.id)
    const captured = (models: Parameters<typeof neededModules>[0]['models']) => neededModules({ models, views: [], jobs: [], signIn: true })
    const both = captured([sales.events((e) => e.crud()).toModel(), refunds.events((e) => e.crud()).toModel()])
    const later = captured([sales.toModel(), refunds.events((e) => e.crud()).toModel()])
    const dir = await project({ '001_sales.sql': 'create table sales (id integer primary key, status text);\ncreate table refunds (id integer primary key, total integer);\n' })
    const newId = counterIds()
    await runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: both, database: undefined, protobaseVersion: '1.0.0', newId })
    await runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: later, database: undefined, protobaseVersion: '1.0.0', newId })
    expect(Object.keys((await readSnapshot(dir))!.model.modules!.changes!.resources!.triggers!)).toEqual(['sales', 'refunds'])
    const { url } = await database()

    await migrate(url, dir, { modules: later })
    const triggers = await query<{ tgname: string }>(url, "select tgname from pg_trigger where tgname like '%_changes' order by tgname")
    expect(triggers.map(({ tgname }) => tgname)).toEqual(['refunds_changes'])
    expect(await migrate(url, dir, { modules: later })).toEqual(['the database is up to date'])
  })

  it('refuses a default organization other than the one the snapshot recorded, before it writes any row of it', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    const organizations = authOf({}, true)
    await runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: organizations, modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    const { url } = await database()
    const other = { ...organizations, organizations: { ...testOrganizations, default: { id: 'other', name: 'Other', slug: 'other' } } }

    await expect(migrate(url, dir, { modules, auth: other })).rejects.toThrow(snapshotBehind)
    expect(await query(url, "select from information_schema.schemata where schema_name = 'auth'")).toEqual([])
  })

  it('applies the files alone while there is no snapshot to take the choice for a module the config turns off from', async () => {
    const tokens = authOf({ personalAccessTokens: { prefix: 'app_' } })
    const dir = await project({ '001_orders.sql': ordersSql })
    await runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: tokens, modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    const { url } = await database()
    await migrate(url, dir, { modules: {}, auth: tokens })
    await rm(path.join(dir, 'protobase.snapshot.json'))
    await writeFile(path.join(dir, 'db/migrations/002_more.sql'), 'create table more (id integer primary key);\n')

    expect(await migrate(url, dir, { modules: {} })).toEqual(['applying 002_more.sql', 'applied 1 migrations', noSnapshot])
  })

  const historyIds = async (url: string) => (await query<{ id: string }>(url, 'select id from migrations.history')).map(({ id }) => id)
  const tokens = authOf({ personalAccessTokens: { prefix: 'app_' } })
  const run = (dir: string, auth_: typeof auth, modules_: typeof modules, id: string, off?: 'keep' | 'archive') =>
    runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: auth_, modules: modules_, database: undefined, protobaseVersion: '1.0.0', newId: () => id, ...(off && { off }) })

  it('records archive chosen for a module the database keeps, with no statement, for its sign-off to find', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await run(dir, tokens, {}, 'first')
    const { url } = await database()
    await migrate(url, dir, { modules: {}, auth: tokens })
    await run(dir, auth, {}, 'kept', 'keep')
    await migrate(url, dir, { modules: {}, auth })
    // Turned on and off again with archive, between two runs of migrate: the database keeps it as it was.
    await run(dir, tokens, {}, 'on')
    await run(dir, auth, {}, 'archived', 'archive')

    expect(await migrate(url, dir, { modules: {}, auth })).toEqual(["applying the framework's decisions", "applied the framework's steps"])
    const [row] = await query<{ id: string; decisions: { modules: { kept: { module: string; off?: { choice: string } }[] } } }>(url, 'select id, decisions from migrations.history order by applied_at desc limit 1')
    expect(row!.id).toBe('archived')
    expect(row!.decisions.modules.kept.find(({ module }) => module === 'personal_access_tokens')?.off?.choice).toBe('archive')
    expect(await migrate(url, dir, { modules: {}, auth })).toEqual(['the database is up to date'])
  })

  it("records the change that turned a module off once a run stopped before its objects and the snapshot moved on", async () => {
    const after = '-- protobase:id own\nselect 1;\n'
    const dir = await project({ '001_orders.sql': ordersSql })
    await run(dir, tokens, {}, 'first')
    const { url } = await database()
    await migrate(url, dir, { modules: {}, auth: tokens })
    await writeFile(path.join(dir, 'db/migrations/002_wait.sql'), `${after}${recordBlock({ id: 'own', number: 2, name: '002_wait', protobaseVersion: '1.0.0', model: 'inherited', additive: true, completed: false }, null)}`)
    await writeFile(path.join(dir, 'db/migrations/002_wait.after.sql'), 'select 1 / (select count(*) from go);\n')
    await query(url, 'create table go (id int)')
    await run(dir, auth, modules, 'off', 'archive')
    await expect(migrate(url, dir, { modules, auth })).rejects.toThrow('division by zero')
    expect(await historyIds(url)).toContain('off:tables')

    // The orders' events on too, which records another change.
    const captured = neededModules({ models: [orders.events((e) => e.crud()).toModel(), lines.toModel()], views: [], jobs: [], signIn: true })
    await run(dir, auth, captured, 'later')
    await query(url, 'insert into go values (1)')
    await migrate(url, dir, { modules: captured, auth })
    expect(await historyIds(url)).toEqual(expect.arrayContaining(['off', 'later']))
  })

  it("applies the files alone, rolled back as one, without the framework's steps", async () => {
    const dir = await project({})
    await earlierMigrate(dir, auth)
    await writeFile(path.join(dir, 'db/migrations/002_bad.sql'), 'select 1 / 0;\n')
    const { url } = await database()
    await expect(migrate(url, dir, null)).rejects.toThrow('division by zero')
    expect(await query(url, "select from pg_namespace where nspname = 'auth'")).toEqual([])
  })

  it('upgrades an app whose files an earlier Protobase wrote, beside its own of the same number, without applying a step twice', async () => {
    const dir = await project({})
    // Before the upgrade: the auth store in a file of the app, applied by the migrate of that time, and the app's own
    // migration of the same number, as from two branches merged.
    await earlierMigrate(dir, auth)
    await writeFile(path.join(dir, 'db/migrations/001_message_search.sql'), 'create table messages (id integer primary key, author text references auth."user" (id));\n')
    const live = await database()
    expect(await migrate(live.url, dir, null)).toEqual(['applying 001_auth.sql', 'applying 001_message_search.sql', 'applied 2 migrations'])
    const steps = await stepCount(live.url)

    // The upgrade: the app's next migration, and the rollup the snapshot now records.
    await writeFile(path.join(dir, 'db/migrations/002_orders.sql'), ordersSql)
    const written = await runMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: () => 'upgrade-id' })
    expect(written.file).toBeUndefined()
    expect(written.change!.tables.map(({ name }) => name)).toEqual(['computed', 'limits'])

    expect((await migrate(live.url, dir)).filter((line) => line.startsWith('applying'))).toEqual([
      "applying the framework's steps (computed, limits)",
      'applying 002_orders.sql',
      "applying the framework's objects on the app's tables (computed)",
    ])
    expect(await stepCount(live.url)).toBe(steps)
    expect(await rollupTrigger(live.url)).toBe(true)
    expect(await migrate(live.url, dir)).toEqual(['the database is up to date'])

    // The same project on a fresh database: the file the earlier Protobase wrote, then the framework's steps after it.
    const fresh = await database()
    expect((await migrate(fresh.url, dir)).filter((line) => line.startsWith('applying'))).toEqual([
      'applying 001_auth.sql',
      "applying the framework's steps (computed, limits)",
      'applying 001_message_search.sql',
      'applying 002_orders.sql',
      "applying the framework's objects on the app's tables (computed)",
    ])
    expect(await stepsTwice(fresh.url)).toEqual([])
    expect(await stepCount(fresh.url)).toBe(steps)
    expect(await newestRecord(fresh.url)).toBe(await newestRecord(live.url))
  })
})
