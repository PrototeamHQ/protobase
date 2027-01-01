import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { recordBlock, type RecordRow } from '../../packages/cli/src/migration/record/record-block'
import { checkMigrationRecord } from '../../packages/server/src/migration-record/check-record'
import { writeBaseline } from '../../packages/cli/src/migration/baseline/write-baseline'
import { frameworkEntries } from '../../packages/cli/src/migration/framework/framework-entries'
import { frameworkSteps } from '../../packages/cli/src/migration/framework/framework-steps'
import { applyMigrations } from '../../packages/cli/src/migration/apply-migrations'
import { recordMigration, type MigrationWritten } from '../../packages/cli/src/migration/snapshot/run-migration'
import { stepsText } from '../../packages/cli/src/migration/snapshot/project-fixture'
import { readSnapshot } from '../../packages/cli/src/migration/snapshot/snapshot-file'
import postgres from 'postgres'
import { f, resource, type ResourceModel } from '@protobase/schema'
import { type AdminAuth, type ModuleApp } from '../../packages/server/src/index'
import { mailFeedbackResource } from '../../packages/server/src/internal'
import { callsSchemaSql, captureSchemaSql, channelSendsSchemaSql, commentsSchemaSql, computedSchemaSql, derivedSchemaSql, userTablesSchemaSql, jobsSchemaSql, limitsSchemaSql, mailFeedbackSchemaSql, neededModules, notificationsSchemaSql, querySchemaSql, realtimeBroadcastsSchemaSql, realtimeRelaySchemaSql, relaySchemaSql, statusSchemaSql, unsubscribesSchemaSql, webhooksSchemaSql, workflowsSchemaSql } from '../../packages/server/src/internal/migrations'
import { createAuth, modelHash, noInput, plainStoreDb, recordTable, runtimeModel, schemaModules, storeNames, storeNamesList, type ModuleTargets, type RecordModel } from '../../packages/server/src/internal'
import { moduleDifference } from '../../packages/server/src/schema-modules/module-difference'
import { functionsVersion } from '../../packages/server/src/jobs/functions-sql'
import { rollupFunctionSql } from '../../packages/server/src/computed/rollup-sql'
import { rollupTargets } from '../../packages/server/src/computed/rollup-targets'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'

// The server's startup read of the record of migrations, on real Postgres: this version over a database a release after
// it migrated, and over one a release before it left. Those releases' rows are the ones their files would insert.

const secret = 'migration-record-test-secret-migration-record'
const authOn = (database: PostgresDatabase) => createAuth({ database: database.pool({ max: 2 }), baseURL: 'http://localhost:1', secret, mailer: false, operator: false, signInProviders: [] })

// The startup read as an app with `auth` and the schema modules `modules` makes it.
const check = (auth: AdminAuth, modules: ModuleTargets = {}) => checkMigrationRecord(plainStoreDb(auth), runtimeModel(auth, modules), '1.0.0')

// This version's model with some modules at other steps, as another release's files record it.
const withSteps = (model: RecordModel, steps: Record<string, number>): RecordModel => {
  const auth = structuredClone(model.auth!)
  for (const [module, step] of Object.entries(steps)) auth.modules[module as keyof typeof auth.modules]!.lastStep = step
  return { auth }
}

const row = (name: string, model: RecordModel, rest: Partial<RecordRow> & { physical?: Record<string, unknown> } = {}): RecordRow => {
  const { physical = { auth: storeNamesList(model.auth!) }, ...other } = rest
  return { id: name, number: Number(name.split('_')[0]), name, protobaseVersion: '1.1.0', model: { model, modelHash: modelHash(model), physical }, additive: true, completed: true, ...other }
}

// The config's auth store, as `protobase migration` and `migrate` read it.
const targetOf = (auth: AdminAuth) => ({ names: storeNames(auth), organizationsOn: false, organizations: undefined })

// The ids of the rows in the record of `database`, in the order their migrations were applied.
const appliedOrder = async (database: PostgresDatabase) => (await sql<{ id: string }>`select id from migrations.history order by applied_at`.execute(database.db)).rows.map(({ id }) => id)

/**
 * What `protobase migration` wrote, with `apply`, which brings `database` to it as `protobase migrate` does: the
 * project's migrations and the framework's steps its snapshot records, for the config's auth store and `modules`.
 */
const recorded = (project: string, auth: AdminAuth, modules: ModuleTargets, written: MigrationWritten) => ({
  ...written,
  text: stepsText(written) ?? '',
  apply: async (database: PostgresDatabase) => {
    const client = postgres(database.url, { max: 1, onnotice: () => {} })
    const framework = { target: { snapshot: await readSnapshot(project), auth: targetOf(auth), modules }, protobaseVersion: '1.0.0' }
    await applyMigrations(client, path.join(project, 'db/migrations'), () => {}, { framework }).finally(() => client.end())
  },
})

// The store as this version's `protobase migration` records it and `protobase migrate` applies it, in a project of its
// own, which the test removes unless it goes on writing migrations there.
const migratedByThisVersion = async (database: PostgresDatabase, keep = false) => {
  const auth = authOn(database)
  const project = await mkdtemp(path.join(tmpdir(), 'protobase-migration-record-'))
  const written = await recordMigration({ projectDir: project, dir: path.join(project, 'db/migrations'), auth: targetOf(auth), modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: () => 'auth-id' })
  await recorded(project, auth, {}, written).apply(database)
  if (!keep) await rm(project, { recursive: true, force: true })
  return { auth, project }
}

// `protobase migration` of the project with the jobs schema on, from its snapshot, compared with `database` when given.
const migrateWithJobs = async (project: string, auth: AdminAuth, database?: PostgresDatabase) =>
  recorded(project, auth, { jobs: noInput }, await recordMigration({
    projectDir: project,
    dir: path.join(project, 'db/migrations'),
    auth: { names: storeNames(auth), organizationsOn: false, organizations: undefined },
    modules: { jobs: noInput },
    database: database && { url: database.url, parts: [], contractions: async () => [], readModule: (id, input) => schemaModules[id].read(database.db, input) },
    protobaseVersion: '1.0.0',
    newId: () => 'jobs-id',
  }))

// `protobase migration` of the project with the schema modules `models` need, compared with `database` when given.
const migrateModels = async (project: string, auth: AdminAuth, models: ResourceModel[], id: string, database?: PostgresDatabase) => {
  const modules = neededModules({ models, views: [], jobs: [], signIn: true })
  const written = await recordMigration({
    projectDir: project,
    dir: path.join(project, 'db/migrations'),
    auth: targetOf(auth),
    modules,
    database: database && { url: database.url, parts: [], contractions: async () => [], readModule: (module, input) => schemaModules[module].read(database.db, input) },
    protobaseVersion: '1.0.0',
    newId: () => id,
  })
  return recorded(project, auth, modules, written)
}

// `protobase migration` of the project with the schema modules `app` needs, with sign-in, compared with `database` when given.
const migrateApp = async (project: string, auth: AdminAuth, app: Partial<ModuleApp>, id: string, database?: PostgresDatabase) => {
  const modules = featureModules(auth, app)
  const written = await recordMigration({
    projectDir: project,
    dir: path.join(project, 'db/migrations'),
    auth: targetOf(auth),
    modules,
    database: database && { url: database.url, parts: [], contractions: async () => [], readModule: (module, input) => schemaModules[module].read(database.db, input) },
    protobaseVersion: '1.0.0',
    newId: () => id,
  })
  return recorded(project, auth, modules, written)
}

const featureModules = (auth: AdminAuth, app: Partial<ModuleApp>) => neededModules({ models: [], views: [], jobs: [], signIn: true, authStore: storeNames(auth), ...app })

const notes = resource('notes').table('notes').fields({ id: f.integer(), body: f.text() }).primaryKey((r) => r.id)
const refunds = resource('refunds').table('refunds').fields({ id: f.integer(), total: f.integer() }).primaryKey((r) => r.id)
const tables = 'create table notes (id integer primary key, body text not null); create table refunds (id integer primary key, total integer not null);'

const lines = resource('lines').table('lines').fields({ id: f.integer(), order_id: f.relation('orders'), quantity: f.integer(), amount: f.integer().formula('quantity * 2') }).primaryKey((r) => r.id)
const orders = resource('orders').table('orders').fields({ id: f.integer(), amount: f.integer().rollup({ from: 'lines', via: 'order_id', fn: 'sum', field: 'amount' }) }).primaryKey((r) => r.id)
const computed = [orders.toModel(), lines.toModel()]
const orderTables = 'create table orders (id integer primary key); create table lines (id integer primary key, order_id integer not null references orders, quantity integer not null); insert into orders values (1); insert into lines values (1, 1, 3), (2, 1, 4);'
const amounts = async (database: PostgresDatabase) => (await sql<{ amount: number }>`select amount from orders`.execute(database.db)).rows

describe.skipIf(!(await postgresTemplateReady('empty')))('the startup read of the record of migrations', () => {
  it('starts on a database the next release migrated by additive files only, and refuses once one is not additive', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth } = await migratedByThisVersion(database)
    await expect(check(auth)).resolves.toBeUndefined()

    const next = withSteps(runtimeModel(auth, {}), { passkeys: 3 })
    await database.exec(recordBlock(row('002_auth', next), null))
    await expect(check(auth)).resolves.toBeUndefined()

    await database.exec(recordBlock(row('003_rename', next, { additive: false, protobaseVersion: '1.2.0' }), null))
    await expect(check(auth)).rejects.toThrow(
      'The database is ahead of Protobase 1.0.0, so the server will not start: it has migrations that break older code since the one this version reads: 003_rename. Rolling back to this version is blocked once they are applied: run Protobase 1.2.0, the version the database matches, or a later one.',
    )
  })

  it('refuses a database the release before left, naming what it lacks, the versions and the two ways out', async () => {
    const database = await openPostgresDatabase('empty')
    const auth = authOn(database)
    await database.exec(recordBlock(row('001_auth', withSteps(runtimeModel(auth, {}), { passkeys: 1 }), { protobaseVersion: '0.9.0' }), null))
    await expect(check(auth)).rejects.toThrow(
      "The database is behind Protobase 1.0.0, so the server will not start: the auth store's passkeys module is at step 1 (passkeys), and this version needs step 2 (rp_id_index). To bring the database up to 1.0.0, run `protobase migrate --plan` to see the migrations it will apply, then `protobase migrate`. Or run Protobase 0.9.0, the version the database matches.",
    )
  })

  it('starts while a plain index is still building, and refuses while a unique one is', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth } = await migratedByThisVersion(database)
    const model = runtimeModel(auth, {})
    await database.exec(recordBlock(row('002_indexes', model, { completed: false, physical: { after: [{ index: 'user_email_idx', unique: false }] } }), null))
    await expect(check(auth)).resolves.toBeUndefined()

    await database.exec(recordBlock(row('003_unique', model, { completed: false, physical: { after: [{ index: 'user_email_key', unique: true }] } }), null))
    await expect(check(auth)).rejects.toThrow("The database's migrations have not finished, so the server will not start: 003_unique has not finished building the unique index user_email_key.")
  })

  it('refuses an app with jobs on a database whose record lacks the jobs schema, and starts once the migration that writes it is applied', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    await expect(check(auth, { jobs: noInput })).rejects.toThrow('the database lacks the jobs schema, which this version needs at step 1 (pg_boss_45)')

    await (await migrateWithJobs(project, auth)).apply(database)
    await expect(check(auth, { jobs: noInput })).resolves.toBeUndefined()
    // The version before, which reads no jobs schema, starts on it too.
    await expect(check(auth)).resolves.toBeUndefined()
    await rm(project, { recursive: true, force: true })
  })

  it('describes with a baseline a jobs schema an earlier migration made, after which the next migration writes nothing', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    await database.exec(jobsSchemaSql())
    await expect(migrateWithJobs(project, auth, database)).rejects.toThrow('The database has the jobs schema, which protobase.snapshot.json does not record: describe it with `protobase migration baseline`')

    const file = await writeBaseline({ projectDir: project, dir: path.join(project, 'db/migrations'), auth: { names: storeNames(auth), organizationsOn: false, organizations: undefined }, modules: { jobs: noInput }, url: database.url, protobaseVersion: '1.0.0', newId: () => 'baseline-id' })
    const text = await readFile(file, 'utf8')
    expect(text).toContain(`-- The jobs schema this version of Protobase needs: at step 1 (pg_boss_45), its functions at version ${functionsVersion}.`)
    await database.exec(text)
    expect((await migrateWithJobs(project, auth, database)).snapshot).toBeUndefined()
    await expect(check(auth, { jobs: noInput })).resolves.toBeUndefined()
    await rm(project, { recursive: true, force: true })
  })

  it('refuses an app with events on a database whose record lacks the change capture, starts once the migration writes it, and keeps the triggers of a resource dropped while another is captured', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    await database.exec(tables)
    const captured = [notes.events((e) => e.crud()).toModel(), refunds.toModel()]
    const app = (models: ResourceModel[]) => neededModules({ models, views: [], jobs: [], signIn: true })
    await expect(check(auth, app(captured))).rejects.toThrow('the database lacks the change capture, which this version needs at step 1 (outbox)')

    await (await migrateModels(project, auth, captured, 'changes-id')).apply(database)
    await expect(check(auth, app(captured))).resolves.toBeUndefined()

    const moved = [notes.toModel(), refunds.events((e) => e.crud()).toModel()]
    const next = await migrateModels(project, auth, moved, 'moved-id')
    expect(next.text).toContain('-- The triggers that capture the changes of refunds.')
    expect(next.text).not.toContain('drop trigger if exists "notes_changes"')
    await next.apply(database)
    await expect(check(auth, app(moved))).resolves.toBeUndefined()
    await database.exec('insert into notes values (1, \'kept\')')
    const { rows } = await sql<{ resource: string }>`select resource from changes.outbox`.execute(database.db)
    expect(rows.map((row) => row.resource)).toEqual(['notes'])
    await rm(project, { recursive: true, force: true })
  })

  it('describes with a baseline a change capture an earlier migration made, after which the next migration writes nothing', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    // An update trigger that fires only when columns other than the ignored ones change, whose condition Postgres words otherwise.
    const logs = resource('logs').table('logs').fields({ id: f.integer(), title: f.text(), views: f.integer() }).primaryKey((r) => r.id).history({ ignore: ['views'] })
    const captured = [notes.events((e) => e.crud()).history().toModel(), refunds.toModel(), logs.toModel()]
    await database.exec(`${tables} create table logs (id integer primary key, title text, views integer);\n${jobsSchemaSql()}\n${captureSchemaSql(captured)}\n${limitsSchemaSql()}`)
    await expect(migrateModels(project, auth, captured, 'refused', database)).rejects.toThrow('The database has the jobs schema, which protobase.snapshot.json does not record')

    const modules = neededModules({ models: captured, views: [], jobs: [], signIn: true })
    const file = await writeBaseline({ projectDir: project, dir: path.join(project, 'db/migrations'), auth: { names: storeNames(auth), organizationsOn: false, organizations: undefined }, modules, url: database.url, protobaseVersion: '1.0.0', newId: () => 'baseline-id' })
    const text = await readFile(file, 'utf8')
    expect(text).toContain("-- The change capture the resources' events and history need: at step 1 (outbox), its capture at version 1, its triggers of notes, logs.")
    expect(text).toContain('-- The history table of the resources with history: at step 2 (history-via).')
    await database.exec(text)
    expect((await migrateModels(project, auth, captured, 'nothing', database)).snapshot).toBeUndefined()
    await expect(check(auth, modules)).resolves.toBeUndefined()
    await rm(project, { recursive: true, force: true })
  })

  it('describes with a baseline the jobs, webhooks, workflows, notifications, comments, mail feedback and opt-outs tables earlier migrations made, after which the next migration writes nothing', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    const commented = resource('notes').table('notes').fields({ id: f.integer(), body: f.text() }).primaryKey((r) => r.id).comments()
    const app: Partial<ModuleApp> = { models: [commented.toModel()], webhooks: { deliveryLog: true }, workflows: { storage: {}, customSteps: true }, notifications: {}, mailFeedback: true, unsubscribe: true }
    // What the migrations of the version before wrote, which wrote the same statements (`written-before-steps.test.ts`), and the limits schema of sign-in.
    await database.exec(`${tables}\n${jobsSchemaSql()}\n${mailFeedbackSchemaSql()}\n${captureSchemaSql([mailFeedbackResource.toModel()])}\n${commentsSchemaSql()}\n${webhooksSchemaSql({ deliveryLog: true })}`)
    await database.exec(`${workflowsSchemaSql({ storage: {}, customSteps: true })}\n${notificationsSchemaSql({}, auth)}\n${unsubscribesSchemaSql()}\n${limitsSchemaSql()}`)
    await expect(migrateApp(project, auth, app, 'refused', database)).rejects.toThrow('The database has the jobs schema, which protobase.snapshot.json does not record')

    const modules = featureModules(auth, app)
    const file = await writeBaseline({ projectDir: project, dir: path.join(project, 'db/migrations'), auth: { names: storeNames(auth), organizationsOn: false, organizations: undefined }, modules, url: database.url, protobaseVersion: '1.0.0', newId: () => 'baseline-id' })
    const text = await readFile(file, 'utf8')
    expect(text).toContain(`-- The jobs schema this version of Protobase needs: at step 1 (pg_boss_45), its functions at version ${functionsVersion}.`)
    expect(text).toContain('-- The webhook subscriptions of webhooks: at step 1 (subscriptions), its functions at version 2.')
    expect(text).toContain("-- The log of every try of the webhook subscriptions' deliveries: at step 2 (tenant_index).")
    expect(text).toContain('-- The workflows, their versions, runs and steps: at step 1 (workflows), its functions at version 28.')
    expect(text).toContain('-- The devices table of notifications: at step 1 (devices).')
    expect(text).toContain('-- The comments table of the resources with comments: at step 1 (comments).')
    expect(text).toContain('-- The table of the bounces and complaints of the mail the app sends: at step 1 (feedback).')
    expect(text).toContain('-- The table of who unsubscribed from which topic of the bulk mail: at step 1 (unsubscribes).')
    await database.exec(text)
    expect((await migrateApp(project, auth, app, 'nothing', database)).snapshot).toBeUndefined()
    await expect(check(auth, modules)).resolves.toBeUndefined()
    await rm(project, { recursive: true, force: true })
  })

  it('writes on a fresh database the modules the config turns on and none it leaves off, refuses startup while one is missing, and refuses a schema renamed', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    const webhooks: Partial<ModuleApp> = { webhooks: {} }
    const written = await migrateApp(project, auth, webhooks, 'webhooks-id')
    expect(written.text).toContain('-- The webhook subscriptions of webhooks.')
    for (const left of ['delivery_log', '"workflows"', '"notifications"', '"comments"', '"mail"']) expect(written.text).not.toContain(left)
    await written.apply(database)
    await expect(check(auth, featureModules(auth, webhooks))).resolves.toBeUndefined()

    const more: Partial<ModuleApp> = { webhooks: { deliveryLog: true }, workflows: {} }
    await expect(check(auth, featureModules(auth, more))).rejects.toThrow('the database lacks the webhook delivery log, which this version needs at step 2 (tenant_index)')
    const next = await migrateApp(project, auth, more, 'more-id')
    expect(next.text).not.toContain('create table if not exists "webhooks"."subscriptions"')
    await next.apply(database)
    await expect(check(auth, featureModules(auth, more))).resolves.toBeUndefined()

    await expect(migrateApp(project, auth, { webhooks: { schema: 'hooks' } }, 'renamed')).rejects.toThrow(`Not implemented: renaming what a migration made: the webhooks schema's schema is "webhooks" in the snapshot and "hooks" now`)
    await expect(check(auth, featureModules(auth, { webhooks: { schema: 'hooks' } }))).rejects.toThrow(`the webhooks schema's schema is "webhooks" in the database and "hooks" now`)
    await rm(project, { recursive: true, force: true })
  })

  it('describes with a baseline the statuses table, the calls schema, the relay, its broadcasts, and the schemas of several processes and SQL sends earlier migrations made, after which the next migration writes nothing', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    const rooms = resource('rooms').table('rooms').fields({ id: f.integer(), members: f.json() }).primaryKey((r) => r.id).live().toModel()
    const channels = { rooms: { members: { field: 'members' } } }
    const app: Partial<ModuleApp> = { models: [rooms], status: {}, calls: {}, realtime: { relay: { channels }, processes: 'many', sqlSends: true } }
    // What the migrations of the version before wrote, which wrote the same statements (`written-before-steps.test.ts`), and the limits schema of sign-in.
    await database.exec(`create table rooms (id integer primary key, members jsonb);\n${jobsSchemaSql()}\n${captureSchemaSql([rooms])}\n${statusSchemaSql({}, auth)}\n${callsSchemaSql()}\n${relaySchemaSql(auth, channels, [rooms])}\n${realtimeRelaySchemaSql()}\n${realtimeBroadcastsSchemaSql()}\n${channelSendsSchemaSql()}\n${limitsSchemaSql()}`)
    const modules = featureModules(auth, app)
    const file = await writeBaseline({ projectDir: project, dir: path.join(project, 'db/migrations'), auth: { names: storeNames(auth), organizationsOn: false, organizations: undefined }, modules, url: database.url, protobaseVersion: '1.0.0', newId: () => 'baseline-id' })
    const text = await readFile(file, 'utf8')
    expect(text).toContain("-- The statuses table of people's own status: at step 1 (statuses).")
    expect(text).toContain('at step 2 (guests).')
    expect(text).toContain('realtime.members with the triggers that keep it from the channel records that list their members: at step 2 (live_revision)')
    expect(text).toContain('-- The relay of Realtime broadcasts and presence between the processes serving the app: at step 1 (relay).')
    expect(text).toContain("-- SQL's broadcasts to the record channels, channels.send(): at step 1 (sends)")
    expect(text).toContain("-- The database's broadcasts to supabase-js topics on the relay: at step 1 (schema)")
    await database.exec(text)
    expect((await migrateApp(project, auth, app, 'nothing', database)).snapshot).toBeUndefined()
    await expect(check(auth, modules)).resolves.toBeUndefined()
    await rm(project, { recursive: true, force: true })
  })

  it('upgrades a step 1 relay snapshot in place, keeping existing channels and installing the withdrawal triggers', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    const rooms = resource('rooms').table('rooms').fields({ id: f.integer(), members: f.json() }).primaryKey((r) => r.id).live().toModel()
    const app = { models: [rooms], realtime: { relay: { channels: { rooms: { members: { field: 'members' } } } } } }
    const modules = featureModules(auth, app)
    // The old release recorded only the session names, and had no live membership triggers.
    const { sessions, session_expires_at } = modules.relay!.names
    const relay = { names: { sessions: sessions!, session_expires_at: session_expires_at! }, resources: { members: modules.relay!.resources.members! } }
    const previous = { ...schemaModules.relay, steps: schemaModules.relay.steps.slice(0, 1) }
    const original = moduleDifference(previous, relay, undefined)
    await database.exec(`create table rooms (id integer primary key, members jsonb);
      insert into rooms values (1, '["reader"]');
      ${jobsSchemaSql()}
${captureSchemaSql([rooms])}
${original.sql}
${limitsSchemaSql()}`)
    const file = await writeBaseline({ projectDir: project, dir: path.join(project, 'db/migrations'), auth: targetOf(auth),
      modules: { ...modules, relay }, url: database.url, protobaseVersion: '1.0.0', newId: () => 'before' })
    await database.exec(await readFile(file, 'utf8'))
    expect((await readSnapshot(project))!.model.modules!.relay).toEqual(original.model)
    const next = await migrateApp(project, auth, app, 'upgrade')
    expect(next.text).toContain('add column live_rev bigint')
    expect(next.text).toContain('create function relay.live_members_changed()')
    expect(next.text).not.toContain('create table if not exists realtime.members')
    await next.apply(database)
    await check(auth, modules)
    expect((await readSnapshot(project))!.model.modules!.relay!.lastStep).toBe(2)
    expect((await sql`select user_id from realtime.members`.execute(database.db)).rows).toEqual([{ user_id: 'reader' }])
    expect((await migrateApp(project, auth, app, 'unchanged', database)).snapshot).toBeUndefined()
    await rm(project, { recursive: true, force: true })
  })

  it("writes the relay on a fresh database after the auth store's steps, and refuses startup naming a module missing", async () => {
    const database = await openPostgresDatabase('empty')
    const auth = authOn(database)
    const project = await mkdtemp(path.join(tmpdir(), 'protobase-migration-record-'))
    const relay: Partial<ModuleApp> = { realtime: { relay: { channels: {} } } }
    const written = await migrateApp(project, auth, relay, 'fresh-id')
    expect(stepsText(written)).toContain('create trigger relay_session_ended')
    await written.apply(database)
    expect(await appliedOrder(database)).toEqual(['fresh-id'])
    await expect(check(auth, featureModules(auth, relay))).resolves.toBeUndefined()
    await expect(check(auth, featureModules(auth, { ...relay, status: {}, calls: {} }))).rejects.toThrow('the database lacks the statuses table of status, which this version needs at step 1 (statuses)')
    await rm(project, { recursive: true, force: true })
  })

  it('baselines a disabled trigger as one to write again, and a trigger of a resource gone from the config as one to keep, then drop once none is captured', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    const gone = resource('gone').table('gone').fields({ id: f.integer() }).primaryKey((r) => r.id).events((e) => e.crud())
    await database.exec(`${tables} create table gone (id integer primary key);\n${jobsSchemaSql()}\n${captureSchemaSql([notes.events((e) => e.crud()).toModel(), refunds.toModel(), gone.toModel()])}`)
    await database.exec('alter table notes disable trigger notes_changes')
    const captured = [notes.events((e) => e.crud()).toModel(), refunds.toModel()]
    const modules = neededModules({ models: captured, views: [], jobs: [], signIn: true })
    const baseline = await writeBaseline({ projectDir: project, dir: path.join(project, 'db/migrations'), auth: { names: storeNames(auth), organizationsOn: false, organizations: undefined }, modules, url: database.url, protobaseVersion: '1.0.0', newId: () => 'baseline-id' })
    expect(await readFile(baseline, 'utf8')).toContain('its triggers of notes, gone.')
    await database.exec(await readFile(baseline, 'utf8'))

    const next = await migrateModels(project, auth, captured, 'next-id', database)
    expect(next.text).toContain('-- The triggers that capture the changes of notes.')
    expect(next.text).not.toContain('"gone_changes"')
    await next.apply(database)
    const { rows } = await sql<{ enabled: string }>`select tgenabled as enabled from pg_trigger where tgname = 'notes_changes'`.execute(database.db)
    expect(rows).toEqual([{ enabled: 'O' }])

    const last = (await migrateModels(project, auth, [notes.toModel(), refunds.toModel()], 'last-id', database)).text
    expect(last).toContain('drop trigger if exists "gone_changes" on "public"."gone";')
    await rm(project, { recursive: true, force: true })
  })

  it("writes the rollups and formulas on a fresh database, sets the rollups' values once the transaction commits, and refuses startup while they are missing", async () => {
    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    await database.exec(orderTables)
    const modules = neededModules({ models: computed, views: [], jobs: [], signIn: true })
    await expect(check(auth, modules)).rejects.toThrow('the database lacks the rollups and formulas, which this version needs at step 1 (rollups)')

    const written = await migrateModels(project, auth, computed, 'computed-id')
    expect(written.change!.after).toContain('update "public"."orders"')
    // The framework's steps committed, as a run stopped before what runs once they commit leaves them: the values are
    // still unset, and startup refuses until `migrate` finishes them.
    const client = postgres(database.url, { max: 1, onnotice: () => {} })
    const steps = await frameworkSteps(client, { snapshot: await readSnapshot(project), auth: targetOf(auth), modules }, '1.0.0')
    if (typeof steps !== 'object') throw new Error('No framework steps to apply')
    const { first, last } = frameworkEntries(steps)
    await client.begin(async (tx) => {
      for (const { text } of [...first, ...last]) await tx.unsafe(text)
    })
    await client.end()
    expect(await amounts(database)).toEqual([{ amount: null }])
    await expect(check(auth, modules)).rejects.toThrow("The database's migrations have not finished, so the server will not start")
    await written.apply(database)
    expect(await amounts(database)).toEqual([{ amount: 14 }])
    expect((await sql<{ done: boolean }>`select completed_at is not null as done from ${sql.raw(recordTable)} where id = 'computed-id'`.execute(database.db)).rows).toEqual([{ done: true }])
    await expect(check(auth, modules)).resolves.toBeUndefined()
    await rm(project, { recursive: true, force: true })
  })

  it('describes with a baseline the rollups and formulas an earlier migration made, after which the next migration writes nothing', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    await database.exec(`${orderTables}\n${computedSchemaSql(computed)}\n${limitsSchemaSql()}`)
    // An earlier version named the tables in a rollup's function as the catalogue qualifies them.
    const [target] = rollupTargets(computed, (model) => `public.${model.table.name}`)
    await database.exec(`${rollupFunctionSql(target!)};`)
    await expect(migrateModels(project, auth, computed, 'refused', database)).rejects.toThrow('The database has the rollups and formulas, which protobase.snapshot.json does not record')

    const modules = neededModules({ models: computed, views: [], jobs: [], signIn: true })
    const file = await writeBaseline({ projectDir: project, dir: path.join(project, 'db/migrations'), auth: { names: storeNames(auth), organizationsOn: false, organizations: undefined }, modules, url: database.url, protobaseVersion: '1.0.0', newId: () => 'baseline-id' })
    const text = await readFile(file, 'utf8')
    expect(text).toContain(`-- ${schemaModules.computed.title}: at step 1 (rollups), its rollup_columns of orders.amount, its formulas of lines.amount, its rollups of orders.amount.`)
    await database.exec(text)
    expect((await migrateModels(project, auth, computed, 'nothing', database)).snapshot).toBeUndefined()
    await expect(check(auth, modules)).resolves.toBeUndefined()
    await rm(project, { recursive: true, force: true })
  })

  it('writes the derived schema and the schemas of user tables on a fresh database, refuses startup while one is missing, and baselines them as an earlier migration made them', async () => {
    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    await database.exec('create table notes (id integer primary key, body text not null, summary text)')
    const summarised = [notes.fields({ id: f.integer(), body: f.text(), summary: f.text().optional().readOnly() }).derived('summary', { into: (r) => r.summary, reads: [] }).toModel()]
    const modules = (userTables: boolean) => neededModules({ models: summarised, views: [], jobs: [], signIn: true, userTables })
    await expect(check(auth, modules(true))).rejects.toThrow('the database lacks the derived schema, which this version needs at step 2 (derived_replica_identity)')

    const migrate = async (dir: string, owner: AdminAuth, id: string, live?: PostgresDatabase) =>
      recorded(dir, owner, modules(true), await recordMigration({ projectDir: dir, dir: path.join(dir, 'db/migrations'), auth: targetOf(owner), modules: modules(true), database: live && { url: live.url, parts: [], contractions: async () => [], readModule: (module, input) => schemaModules[module].read(live.db, input) }, protobaseVersion: '1.0.0', newId: () => id }))
    await (await migrate(project, auth, 'derived-id')).apply(database)
    await expect(check(auth, modules(true))).resolves.toBeUndefined()
    expect((await sql<{ name: string }>`select name from derived.declared`.execute(database.db)).rows).toEqual([{ name: 'notes.summary' }])
    await rm(project, { recursive: true, force: true })

    const earlier = await openPostgresDatabase('empty')
    const second = await migratedByThisVersion(earlier, true)
    await earlier.exec(`create table notes (id integer primary key, body text not null, summary text);\n${jobsSchemaSql()}\n${captureSchemaSql(summarised)}\n${derivedSchemaSql(summarised)}\n${userTablesSchemaSql()}\n${limitsSchemaSql()}`)
    const baseline = await writeBaseline({ projectDir: second.project, dir: path.join(second.project, 'db/migrations'), auth: { names: storeNames(second.auth), organizationsOn: false, organizations: undefined }, modules: modules(true), url: earlier.url, protobaseVersion: '1.0.0', newId: () => 'baseline-id' })
    const text = await readFile(baseline, 'utf8')
    expect(text).toContain("-- The state of the resources' derived values and what they read: at step 2 (derived_replica_identity), its values of notes.summary.")
    expect(text).toContain('-- The schemas of the tables users add and of their definitions, and pg_trgm: at step 2 (organization_indexes).')
    await earlier.exec(text)
    expect((await migrate(second.project, second.auth, 'nothing', earlier)).snapshot).toBeUndefined()
    await expect(check(second.auth, modules(true))).resolves.toBeUndefined()
    await rm(second.project, { recursive: true, force: true })
  })

  it("writes the query role on a fresh database after the auth store's steps, baselines one an earlier migration made, and writes only the grants of a resource added", async () => {
    const queries = (models: ResourceModel[]): Partial<ModuleApp> => ({ models, readOnlyQueries: true })
    const fresh = await openPostgresDatabase('empty')
    const freshAuth = authOn(fresh)
    const freshProject = await mkdtemp(path.join(tmpdir(), 'protobase-migration-record-'))
    await fresh.exec(tables)
    const written = await migrateApp(freshProject, freshAuth, queries([notes.toModel()]), 'fresh-id')
    expect(stepsText(written)).toContain('-- The role read-only queries run as')
    await written.apply(fresh)
    expect(await appliedOrder(fresh)).toEqual(['fresh-id'])
    await expect(check(freshAuth, featureModules(freshAuth, queries([notes.toModel()])))).resolves.toBeUndefined()
    await rm(freshProject, { recursive: true, force: true })

    const database = await openPostgresDatabase('empty')
    const { auth, project } = await migratedByThisVersion(database, true)
    await expect(check(auth, featureModules(auth, queries([notes.toModel()])))).rejects.toThrow("the database lacks the query role of read-only queries, which this version needs at step 1 (role)")
    // What the migration of the version before wrote, which wrote the same statements (`written-before-steps.test.ts`), and the limits schema of sign-in.
    await database.exec(`${tables}\n${querySchemaSql([notes.toModel()], auth)}\n${limitsSchemaSql()}`)
    const modules = featureModules(auth, queries([notes.toModel()]))
    const baseline = await writeBaseline({ projectDir: project, dir: path.join(project, 'db/migrations'), auth: { names: storeNames(auth), organizationsOn: false, organizations: undefined }, modules, url: database.url, protobaseVersion: '1.0.0', newId: () => 'baseline-id' })
    const text = await readFile(baseline, 'utf8')
    expect(text).toContain("-- The role read-only queries run as, which reads only the resources' tables: at step 1 (role), its runner at version 1, its grants of notes.")
    await database.exec(text)
    expect((await migrateApp(project, auth, queries([notes.toModel()]), 'nothing', database)).snapshot).toBeUndefined()
    await expect(check(auth, modules)).resolves.toBeUndefined()

    const both = queries([notes.toModel(), refunds.toModel()])
    await expect(check(auth, featureModules(auth, both))).rejects.toThrow("the query role of read-only queries lacks its grants of refunds")
    const added = await migrateApp(project, auth, both, 'added-id', database)
    expect(added.text).toContain('-- The grants of the query role of refunds.')
    expect(added.text).not.toContain('of notes.')
    expect(added.text).not.toContain('create schema if not exists query')
    expect(added.text).not.toContain('run_read_only')
    await added.apply(database)
    await expect(check(auth, featureModules(auth, both))).resolves.toBeUndefined()
    const role = sql.raw("left(current_database(), 57) || '_query'")
    const reads = await sql<{ refunds: boolean }>`select has_table_privilege(${role}, 'refunds', 'select') as refunds`.execute(database.db)
    expect(reads.rows).toEqual([{ refunds: true }])
    await rm(project, { recursive: true, force: true })
    // Roles belong to the whole server, so each database's query role goes with it.
    for (const one of [fresh, database]) await one.exec(`do $$ begin execute format('drop owned by %I', left(current_database(), 57) || '_query'); execute format('drop role %I', left(current_database(), 57) || '_query'); end $$`)
  })
})
