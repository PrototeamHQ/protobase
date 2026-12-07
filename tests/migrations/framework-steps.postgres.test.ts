import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import postgres from 'postgres'
import { afterEach, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { neededModules } from '@protobase/server'
import { noInput } from '@protobase/server/internal'
import { applyMigrations } from '../../packages/cli/src/migration/apply-migrations'
import { planMigrations } from '../../packages/cli/src/migration/plan-migrations'
import { noSnapshot, snapshotBehind } from '../../packages/cli/src/migration/framework/framework-steps'
import { earlierMigrate } from '../../packages/cli/src/migration/snapshot/earlier-fixture'
import { authOf, counterIds } from '../../packages/cli/src/migration/snapshot/project-fixture'
import { recordMigration } from '../../packages/cli/src/migration/snapshot/run-migration'
import { readSnapshot, writeSnapshot } from '../../packages/cli/src/migration/snapshot/snapshot-file'
import { recordBlock } from '../../packages/cli/src/migration/record/record-block'
import { trialContractions } from '../../packages/cli/src/migration/older-code/trial'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'

// `protobase migrate` applies the framework's own steps that the project's snapshot records, around the app's own
// migrations: on a fresh database, on one an earlier Protobase migrated with the files it wrote then, and beside an
// app migration that has the number of one of those files.

const auth = authOf()
const lines = resource('lines').table('lines').fields({ id: f.integer(), order_id: f.relation('orders') }).primaryKey((r) => r.id)
const orders = resource('orders').table('orders').fields({ id: f.integer(), count: f.integer().rollup({ from: 'lines', via: 'order_id', fn: 'count' }) }).primaryKey((r) => r.id)
// The rollup's trigger goes on the app's own tables.
const modules = neededModules({ models: [orders.toModel(), lines.toModel()], views: [], jobs: [], signIn: true })

// The app's tables, which the rollup's trigger goes on.
const ordersSql = 'create table orders (id integer primary key, owner text);\ncreate table lines (id integer primary key, order_id integer references orders (id));\n'

// The ids of one run of `protobase migration`, in the order it takes them.
const ids = (...taken: string[]) => () => taken.shift()!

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
    // Sign-in off, so no migration of the auth store comes before the steps.
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: undefined, modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    const { url } = await database()
    const output: string[] = []
    const client = postgres(url, { max: 1, onnotice: () => {} })
    const contractions = () => Promise.reject(new Error('the plan ran the trial'))
    const target = { snapshot: await readSnapshot(dir), auth: undefined, modules, contractions }
    await planMigrations(client, path.join(dir, 'db/migrations'), (text) => output.push(text), { target, protobaseVersion: '1.0.0' }).finally(() => client.end())
    expect(output.at(-1)).toBe("1 migrations and the framework's steps to apply; nothing was applied\n")
    expect(await query(url, "select from information_schema.schemata where schema_name in ('auth', 'migrations')")).toEqual([])
  })

  it("applies them once on a fresh database: the tables before the app's migrations, the objects on its tables after", async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    const { url } = await database()

    const output = await migrate(url, dir)
    // The auth store's migration states the framework's model, so the schema modules' steps follow it.
    expect(output.filter((line) => line.startsWith('applying'))).toEqual([
      'applying 001_orders.sql',
      'applying 002_auth.sql',
      "applying the framework's steps (computed, limits)",
      "applying the framework's objects on the app's tables (computed)",
    ])
    expect(await stepsTwice(url)).toEqual([])
    expect(await rollupTrigger(url)).toBe(true)
    expect(await newestRecord(url)).toBe((await readSnapshot(dir))!.endsAt.id)
    expect(await migrate(url, dir)).toEqual(['the database is up to date'])
  })

  it('refuses, applying nothing of them, a snapshot that does not record what the config needs', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    const { url } = await database()
    await expect(migrate(url, dir)).rejects.toThrow(snapshotBehind)
    expect(await query(url, "select from pg_namespace where nspname = 'auth'")).toEqual([])
    // Refused before the record is read, so before what a stopped run left unfinished is finished.
    expect(await query(url, "select from pg_namespace where nspname = 'migrations'")).toEqual([])
  })

  it("goes on from the framework's tables when a run stopped before their objects, applying nothing twice", async () => {
    // The app's own migration with an .after.sql, whose batch commits the framework's tables, then fails until `go` holds a row.
    const after = "-- protobase:id own\nselect 1;\n"
    const dir = await project({})
    const ids = ['auth', 'change']
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: () => ids.shift()! })
    await writeFile(path.join(dir, 'db/migrations/002_orders.sql'), ordersSql)
    await writeFile(path.join(dir, 'db/migrations/003_wait.sql'), `${after}${recordBlock({ id: 'own', number: 3, name: '003_wait', protobaseVersion: '1.0.0', model: 'inherited', additive: true, completed: false }, null)}`)
    await writeFile(path.join(dir, 'db/migrations/003_wait.after.sql'), 'select 1 / (select count(*) from go);\n')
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

  it("goes on after a run stopped once the tables dropped a moved rollup's function, recording them once", async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    const newId = counterIds()
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: undefined, modules, database: undefined, protobaseVersion: '1.0.0', newId })
    const { url } = await database()
    await migrate(url, dir, { modules })

    // The orders move to another table, which the app's own migration makes, then waits until `go` holds a row.
    const moved = resource('orders').table('orders_moved').fields({ id: f.integer(), count: f.integer().rollup({ from: 'lines', via: 'order_id', fn: 'count' }) }).primaryKey((r) => r.id)
    const movedModules = neededModules({ models: [moved.toModel(), lines.toModel()], views: [], jobs: [], signIn: true })
    const ids = ['moved-auth', 'moved']
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: undefined, modules: movedModules, database: undefined, protobaseVersion: '1.0.0', newId: () => ids.shift()! })
    await writeFile(path.join(dir, 'db/migrations/002_move.sql'), `-- protobase:id move\ncreate table orders_moved (id integer primary key);\n${recordBlock({ id: 'move', number: 2, name: '002_move', protobaseVersion: '1.0.0', model: 'inherited', additive: false, completed: false }, null)}`)
    await writeFile(path.join(dir, 'db/migrations/002_move.after.sql'), 'select 1 / (select count(*) from go);\n')
    await query(url, 'create table go (id int)')
    await expect(migrate(url, dir, { modules: movedModules })).rejects.toThrow('division by zero')
    expect(await query(url, "select id from migrations.history where id like 'moved%'")).toEqual([{ id: 'moved:tables' }])

    await query(url, 'insert into go values (1)')
    await migrate(url, dir, { modules: movedModules })
    expect(await newestRecord(url)).toBe('moved')
    expect(await query(url, "select from information_schema.columns where table_name = 'orders_moved' and column_name = 'count'")).toHaveLength(1)
  })

  it('writes the objects again on a retry that moves them back to the table the stopped run moved them from', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: undefined, modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    const { url } = await database()
    await migrate(url, dir, { modules })

    // The orders move to another table, as above, and the run stops once the tables dropped the rollup's objects.
    const moved = resource('orders').table('orders_moved').fields({ id: f.integer(), count: f.integer().rollup({ from: 'lines', via: 'order_id', fn: 'count' }) }).primaryKey((r) => r.id)
    const movedModules = neededModules({ models: [moved.toModel(), lines.toModel()], views: [], jobs: [], signIn: true })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: undefined, modules: movedModules, database: undefined, protobaseVersion: '1.0.0', newId: ids('moved-auth', 'moved') })
    await writeFile(path.join(dir, 'db/migrations/002_move.sql'), `-- protobase:id move\ncreate table orders_moved (id integer primary key);\n${recordBlock({ id: 'move', number: 2, name: '002_move', protobaseVersion: '1.0.0', model: 'inherited', additive: false, completed: false }, null)}`)
    await writeFile(path.join(dir, 'db/migrations/002_move.after.sql'), 'select 1 / (select count(*) from go);\n')
    await query(url, 'create table go (id int)')
    await expect(migrate(url, dir, { modules: movedModules })).rejects.toThrow('division by zero')

    // The project moves them back before the retry.
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: undefined, modules, database: undefined, protobaseVersion: '1.0.0', newId: ids('back-auth', 'back') })
    await query(url, 'insert into go values (1)')
    await migrate(url, dir, { modules })
    expect(await newestRecord(url)).toBe('back')
    await query(url, 'insert into orders (id) values (1); insert into lines (id, order_id) values (1, 1)')
    expect(await query(url, 'select count from orders')).toEqual([{ count: 1 }])
  })

  it("makes the schema modules on a fresh database after two auth migrations, whose rows keep the modules the database has", async () => {
    const dir = await project({})
    const jobs = { jobs: noInput }
    const newId = counterIds()
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: jobs, database: undefined, protobaseVersion: '1.0.0', newId })
    // Tokens on: a second auth migration, written while the snapshot records the jobs schema no file makes.
    const tokens = authOf({ personalAccessTokens: { prefix: 'app_' } })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: tokens, modules: jobs, database: undefined, protobaseVersion: '1.0.0', newId })
    const { url } = await database()

    expect((await migrate(url, dir, { modules: jobs, auth: tokens })).filter((line) => line.startsWith('applying'))).toEqual(['applying 001_auth.sql', 'applying 002_auth.sql', "applying the framework's steps (jobs)"])
    expect(await query(url, "select from pg_namespace where nspname = 'jobs'")).toHaveLength(1)
    expect(await migrate(url, dir, { modules: jobs, auth: tokens })).toEqual(['the database is up to date'])
  })

  it('refuses a snapshot that lacks what the config needs even when the database has it already', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    const { url } = await database()
    await migrate(url, dir)
    const snapshot = (await readSnapshot(dir))!
    const { computed: _, ...rest } = snapshot.model.modules!
    await writeSnapshot(dir, { ...snapshot, model: { ...snapshot.model, modules: rest } })
    await expect(migrate(url, dir)).rejects.toThrow(snapshotBehind)
  })

  it('keeps a module the config no longer needs as a fresh database makes it, without the objects the snapshot kept of it', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    // The rollup gone: the snapshot keeps the module, with the column its rollup added, which a fresh database never had.
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: () => 'retired' })
    expect((await readSnapshot(dir))!.model.modules?.computed?.resources).toBeDefined()
    const { url } = await database()

    await migrate(url, dir, { modules: {} })
    expect(await newestRecord(url)).toBe('retired')
    expect(await migrate(url, dir, { modules: {} })).toEqual(['the database is up to date'])
  })

  it('records under a name of their own the steps of a snapshot the database has a row of already, as one it comes back to', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: ids('auth', 'first') })
    const first = (await readSnapshot(dir))!
    const { url } = await database()
    await migrate(url, dir)

    // The rollup gone, which drops its trigger; then the project goes back to the first snapshot.
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: () => 'retired' })
    await migrate(url, dir, { modules: {} })
    expect(await rollupTrigger(url)).toBe(false)
    await writeSnapshot(dir, first)
    await migrate(url, dir)
    expect(await rollupTrigger(url)).toBe(true)
    expect(await query(url, "select id from migrations.history where id not in ('auth') and id not like '%:tables' order by applied_at")).toEqual([{ id: 'first' }, { id: 'retired' }, { id: 'first#2' }])
    expect(await migrate(url, dir)).toEqual(['the database is up to date'])
  })

  it('goes back to a snapshot without a module a later one added, which the database keeps and the config does not need', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: ids('auth', 'first') })
    const first = (await readSnapshot(dir))!
    const { url } = await database()
    await migrate(url, dir)

    // The rollup gone and the jobs schema on; then the project goes back to the first snapshot, which has no jobs.
    const later = { limits: modules.limits!, jobs: noInput }
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: later, database: undefined, protobaseVersion: '1.0.0', newId: () => 'later' })
    await migrate(url, dir, { modules: later })
    expect(await rollupTrigger(url)).toBe(false)
    await writeSnapshot(dir, first)
    await migrate(url, dir)
    expect(await rollupTrigger(url)).toBe(true)
    expect(await query(url, "select from pg_namespace where nspname = 'jobs'")).toHaveLength(1)
  })

  it("applies the tables again under a name of their own when it comes back to a snapshot whose stopped run another one finished over", async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: undefined, modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    const { url } = await database()
    await migrate(url, dir, { modules })

    // The orders move to another table, and the run stops once the tables dropped the rollup's function.
    const moved = resource('orders').table('orders_moved').fields({ id: f.integer(), count: f.integer().rollup({ from: 'lines', via: 'order_id', fn: 'count' }) }).primaryKey((r) => r.id)
    const movedModules = neededModules({ models: [moved.toModel(), lines.toModel()], views: [], jobs: [], signIn: true })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: undefined, modules: movedModules, database: undefined, protobaseVersion: '1.0.0', newId: ids('moved-auth', 'moved') })
    const movedSnapshot = (await readSnapshot(dir))!
    await writeFile(path.join(dir, 'db/migrations/002_move.sql'), `-- protobase:id move\ncreate table orders_moved (id integer primary key);\n${recordBlock({ id: 'move', number: 2, name: '002_move', protobaseVersion: '1.0.0', model: 'inherited', additive: false, completed: false }, null)}`)
    await writeFile(path.join(dir, 'db/migrations/002_move.after.sql'), 'select 1 / (select count(*) from go);\n')
    await query(url, 'create table go (id int)')
    await expect(migrate(url, dir, { modules: movedModules })).rejects.toThrow('division by zero')

    // The project moves them back, which a run finishes; then it comes back to the move, whose run stops again.
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: undefined, modules, database: undefined, protobaseVersion: '1.0.0', newId: ids('back-auth', 'back') })
    const back = (await readSnapshot(dir))!
    await query(url, 'insert into go values (1)')
    await migrate(url, dir, { modules })
    await writeSnapshot(dir, movedSnapshot)
    await writeFile(path.join(dir, 'db/migrations/003_wait.sql'), `-- protobase:id wait\nselect 1;\n${recordBlock({ id: 'wait', number: 3, name: '003_wait', protobaseVersion: '1.0.0', model: 'inherited', additive: true, completed: false }, null)}`)
    await writeFile(path.join(dir, 'db/migrations/003_wait.after.sql'), 'select 1 / (select count(*) from go2);\n')
    await query(url, 'create table go2 (id int)')
    await expect(migrate(url, dir, { modules: movedModules })).rejects.toThrow('division by zero')
    expect(await query(url, "select id from migrations.history where id like 'moved%' order by applied_at")).toEqual([{ id: 'moved:tables' }, { id: 'moved#2:tables' }])

    // Going back once more finds the rollup's function gone, and makes it again.
    await writeSnapshot(dir, back)
    await query(url, 'insert into go2 values (1)')
    await migrate(url, dir, { modules })
    await query(url, 'insert into orders (id) values (1); insert into lines (id, order_id) values (1, 1)')
    expect(await query(url, 'select count from orders')).toEqual([{ count: 1 }])
  })

  it('records under a name of their own the steps of what the snapshot records that the config needs only now', async () => {
    const doubled = resource('orders').table('orders').fields({ id: f.integer(), count: f.integer().rollup({ from: 'lines', via: 'order_id', fn: 'count' }), doubled: f.integer().formula('id * 2') }).primaryKey((r) => r.id)
    const withFormula = neededModules({ models: [doubled.toModel(), lines.toModel()], views: [], jobs: [], signIn: true })
    const dir = await project({ '001_orders.sql': ordersSql })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: withFormula, database: undefined, protobaseVersion: '1.0.0', newId: ids('auth', 'first') })
    const { url } = await database()

    // A config without the formula, whose column the snapshot keeps, then with it again.
    await migrate(url, dir)
    expect(await newestRecord(url)).toBe('first')
    await migrate(url, dir, { modules: withFormula })
    expect(await query(url, "select from information_schema.columns where table_name = 'orders' and column_name = 'doubled'")).toHaveLength(1)
    expect(await query(url, "select id from migrations.history where id not in ('auth') and id not like '%:tables' order by applied_at")).toEqual([{ id: 'first' }, { id: 'first#2' }])
    expect(await migrate(url, dir, { modules: withFormula })).toEqual(['the database is up to date'])
  })

  it('records a change of the model that needs no statement, as a formula field renamed over its column', async () => {
    const count = f.integer().rollup({ from: 'lines', via: 'order_id', fn: 'count' })
    const formulas = {
      doubled: resource('orders').table('orders').fields({ id: f.integer(), count, doubled: f.integer().formula('id * 2') }).primaryKey((r) => r.id),
      twice: resource('orders').table('orders').fields({ id: f.integer(), count, twice: f.integer().formula('id * 2').column('doubled') }).primaryKey((r) => r.id),
    }
    const modulesOf = (name: keyof typeof formulas) => neededModules({ models: [formulas[name].toModel(), lines.toModel()], views: [], jobs: [], signIn: true })
    const dir = await project({ '001_orders.sql': ordersSql })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: modulesOf('doubled'), database: undefined, protobaseVersion: '1.0.0', newId: ids('auth', 'first') })
    const { url } = await database()
    await migrate(url, dir, { modules: modulesOf('doubled') })

    const renamed = await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: modulesOf('twice'), database: undefined, protobaseVersion: '1.0.0', newId: () => 'renamed' })
    expect(renamed.change).toMatchObject({ tables: [], objects: [] })
    expect(Object.keys((await readSnapshot(dir))!.model.modules!.computed!.resources!.formulas!)).toEqual(['orders.twice'])
    expect(await migrate(url, dir, { modules: modulesOf('twice') })).toEqual(["applying the framework's model, which needs no statement", "applied the framework's steps"])
    expect(await newestRecord(url)).toBe('renamed')
    expect(await migrate(url, dir, { modules: modulesOf('twice') })).toEqual(['the database is up to date'])
    expect((await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: modulesOf('twice'), database: undefined, protobaseVersion: '1.0.0', newId: () => 'again' })).change).toBeUndefined()
  })

  it("records a formula's new expression as additive, its column made again by the objects after the app's files", async () => {
    const count = f.integer().rollup({ from: 'lines', via: 'order_id', fn: 'count' })
    const formulaOf = (expression: string) => resource('orders').table('orders').fields({ id: f.integer(), count, doubled: f.integer().formula(expression) }).primaryKey((r) => r.id)
    const modulesOf = (expression: string) => neededModules({ models: [formulaOf(expression).toModel(), lines.toModel()], views: [], jobs: [], signIn: true })
    const dir = await project({ '001_orders.sql': ordersSql })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: modulesOf('id * 2'), database: undefined, protobaseVersion: '1.0.0', newId: ids('auth', 'first') })
    const { url } = await database()
    await migrate(url, dir, { modules: modulesOf('id * 2') })

    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: modulesOf('id * 3'), database: undefined, protobaseVersion: '1.0.0', newId: () => 'tripled' })
    await writeFile(path.join(dir, 'db/migrations/002_notes.sql'), 'alter table orders add column note text;\n')
    const client = postgres(url, { max: 1, onnotice: () => {} })
    const target = { snapshot: await readSnapshot(dir), auth, modules: modulesOf('id * 3'), contractions: (sections: Parameters<typeof trialContractions>[1], dropped: readonly string[]) => trialContractions(url, sections, dropped) }
    await applyMigrations(client, path.join(dir, 'db/migrations'), () => {}, { framework: { target, protobaseVersion: '1.0.0' } }).finally(() => client.end())

    expect(await query(url, "select id, additive from migrations.history where id like 'tripled%' order by applied_at")).toEqual([{ id: 'tripled:tables', additive: true }, { id: 'tripled', additive: true }])
    expect(await query(url, 'select doubled from orders')).toEqual([])
  })

  it('makes a fresh database without the triggers the snapshot keeps for older code of a resource no longer captured, and records it so', async () => {
    const sales = resource('sales').table('sales').fields({ id: f.integer(), status: f.text() }).primaryKey((r) => r.id)
    const refunds = resource('refunds').table('refunds').fields({ id: f.integer(), total: f.integer() }).primaryKey((r) => r.id)
    const captured = (models: Parameters<typeof neededModules>[0]['models']) => neededModules({ models, views: [], jobs: [], signIn: true })
    const both = captured([sales.events((e) => e.crud()).toModel(), refunds.events((e) => e.crud()).toModel()])
    const later = captured([sales.toModel(), refunds.events((e) => e.crud()).toModel()])
    const dir = await project({ '001_sales.sql': 'create table sales (id integer primary key, status text);\ncreate table refunds (id integer primary key, total integer);\n' })
    const newId = counterIds()
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: both, database: undefined, protobaseVersion: '1.0.0', newId })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: later, database: undefined, protobaseVersion: '1.0.0', newId })
    expect(Object.keys((await readSnapshot(dir))!.model.modules!.changes!.resources!.triggers!)).toEqual(['sales', 'refunds'])
    const { url } = await database()

    await migrate(url, dir, { modules: later })
    const triggers = await query<{ tgname: string }>(url, "select tgname from pg_trigger where tgname like '%_changes' order by tgname")
    expect(triggers.map(({ tgname }) => tgname)).toEqual(['refunds_changes'])
    expect(await migrate(url, dir, { modules: later })).toEqual(['the database is up to date'])
  })

  it('makes a fresh database without the triggers the snapshot keeps of a resource the config no longer names', async () => {
    const sales = resource('sales').table('sales').fields({ id: f.integer(), status: f.text() }).primaryKey((r) => r.id)
    const refunds = resource('refunds').table('refunds').fields({ id: f.integer(), total: f.integer() }).primaryKey((r) => r.id)
    const captured = (models: Parameters<typeof neededModules>[0]['models']) => neededModules({ models, views: [], jobs: [], signIn: true })
    const both = captured([sales.events((e) => e.crud()).toModel(), refunds.events((e) => e.crud()).toModel()])
    const later = captured([refunds.events((e) => e.crud()).toModel()])
    const dir = await project({ '001_sales.sql': 'create table sales (id integer primary key, status text);\ncreate table refunds (id integer primary key, total integer);\n' })
    const newId = counterIds()
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: both, database: undefined, protobaseVersion: '1.0.0', newId })
    await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules: later, database: undefined, protobaseVersion: '1.0.0', newId })
    expect(Object.keys((await readSnapshot(dir))!.model.modules!.changes!.resources!.triggers!)).toEqual(['sales', 'refunds'])
    const { url } = await database()

    await migrate(url, dir, { modules: later })
    const triggers = await query<{ tgname: string }>(url, "select tgname from pg_trigger where tgname like '%_changes' order by tgname")
    expect(triggers.map(({ tgname }) => tgname)).toEqual(['refunds_changes'])
    expect(await migrate(url, dir, { modules: later })).toEqual(['the database is up to date'])
  })

  it('applies the files alone without a snapshot, comparing nothing before them, and says the steps wait for one', async () => {
    const dir = await project({ '001_orders.sql': ordersSql })
    const { url } = await database()
    const client = postgres(url, { max: 1, onnotice: () => {} })
    const planned: string[] = []
    await planMigrations(client, path.join(dir, 'db/migrations'), (text) => planned.push(text), { target: { snapshot: undefined, auth: undefined, modules }, protobaseVersion: '1.0.0' }).finally(() => client.end())
    expect(planned.at(-1)).toBe(`-- ${noSnapshot}\n`)

    expect(await migrate(url, dir, { modules })).toEqual(['applying 001_orders.sql', 'applied 1 migrations', noSnapshot])
    expect(await query(url, "select from pg_class where relname = 'orders'")).toHaveLength(1)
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
    const written = await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth, modules, database: undefined, protobaseVersion: '1.0.0', newId: () => 'upgrade-id' })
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
