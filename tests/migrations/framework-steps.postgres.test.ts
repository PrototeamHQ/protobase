import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import postgres from 'postgres'
import { afterEach, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { neededModules } from '@protobase/server'
import { applyMigrations } from '../../packages/cli/src/migration/apply-migrations'
import { snapshotBehind } from '../../packages/cli/src/migration/framework/framework-steps'
import { earlierMigrate } from '../../packages/cli/src/migration/snapshot/earlier-fixture'
import { authOf, counterIds } from '../../packages/cli/src/migration/snapshot/project-fixture'
import { runMigration } from '../../packages/cli/src/migration/snapshot/run-migration'
import { readSnapshot } from '../../packages/cli/src/migration/snapshot/snapshot-file'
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
  const migrate = async (url: string, projectDir: string, framework: { modules: typeof modules } | null = { modules }) => {
    const output: string[] = []
    const client = postgres(url, { max: 1, onnotice: () => {} })
    const target = framework && { snapshot: await readSnapshot(projectDir), auth, modules: framework.modules }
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
