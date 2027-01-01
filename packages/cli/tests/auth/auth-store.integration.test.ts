import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { getMigrations } from 'better-auth/db/migration'
import pg from 'pg'
import postgres from 'postgres'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Kysely, PostgresDialect } from 'kysely'
import { f, resource } from '@protobase/schema'
import { createOrganization, createUser, unauthorized, type AdminAuth } from '@protobase/server'
import { authSchemaDrift, buildAuth, createAuth, legacyVersions, noInput, organizationsInput, plainStoreDb, runtimeModel, stepsOfVersions, storeNames } from '@protobase/server/internal'
import { authSchemaMigration, checkMigrationRecord, checkResourcesOutsideAuthStore } from '@protobase/server/internal/migrations'
import { runMigration } from '../../src/migration/snapshot/run-migration'
import { readSnapshot } from '../../src/migration/snapshot/snapshot-file'
import { protobaseVersion } from '../../src/version/version'
import { applyMigrations, lockTaken } from '../../src/migration/apply-migrations'
import { startServe } from '../../src/serve/lifecycle'
import { startWorker } from '../../src/worker/start-worker'
import { configModules } from '../../src/config/project-modules'
import { releaseSteps } from '../../src/migration/release/release-steps'
import { migrationProject } from '../../src/migration/migration-project'
import { loadBundle } from '../../src/serve/load-bundle'
import { migrateRelease } from '../../src/serve/migrate-release'
import { manifestFile } from '../../src/bundle/manifest'
import { servedConfig } from '../support/served-config'
import { bin, root, run } from '../support/auth-project'
import { databaseReachable, testDatabaseUrl } from '../support/database'
import { withDatabase } from '../support/serve-process'

// afterAll drops every database the tests made, one at a time, and a loaded Postgres takes seconds for some drops.
vi.setConfig({ hookTimeout: 30_000 })

const url = testDatabaseUrl()
const reachable = await databaseReachable(url)
const secret = 'integration-test-secret-integration-test'

const maintenance = () => postgres(withDatabase(url, 'postgres'), { max: 1, onnotice: () => {} })

// Each test gets a database of its own, dropped afterwards.
const databases: string[] = []
const createDatabase = async () => {
  const name = `protobase_auth_store_${randomBytes(4).toString('hex')}`
  const sql = maintenance()
  await sql.unsafe(`create database ${name}`)
  await sql.end()
  databases.push(name)
  return withDatabase(url, name)
}

// The same store as `authOn`'s, as a served config's `auth` describes it: in the database's search path, without mail or providers.
const storeAuth = { schema: 'public', mailer: false, operator: false, signInProviders: [] } as const

const pools: pg.Pool[] = []
const authOn = (databaseUrl: string, options: pg.PoolConfig = {}) => {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 2, ...options })
  pools.push(pool)
  return createAuth({ database: pool, baseURL: 'http://localhost:1', secret, mailer: false, operator: false, signInProviders: [] })
}

const query = async <Row extends object>(databaseUrl: string, text: string) => {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  const rows = await sql.unsafe<Row[]>(text)
  await sql.end()
  return [...rows]
}

// Applies `text` in one transaction, as a migration is.
const applyText = async (databaseUrl: string, text: string) => {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  await sql.begin((tx) => tx.unsafe(text)).finally(() => sql.end())
}

// The config's auth store as `protobase migration` and `protobase migrate` take it.
const targetOf = (auth: AdminAuth) => ({ names: storeNames(auth), organizationsOn: Boolean(auth.organizations), organizations: organizationsInput(auth.organizations?.options) })

// A project of its own, with its migrations in db/migrations.
const projects: string[] = []
const createProject = async () => {
  const project = await mkdtemp(path.join(tmpdir(), 'protobase-auth-store-'))
  projects.push(project)
  await mkdir(path.join(project, 'db/migrations'), { recursive: true })
  return project
}

/**
 * Brings the store of `auth` to every step of this version as an app does: `protobase migration` records them in the
 * snapshot of `project`, a new one by default, and `protobase migrate` applies them, so the record of migrations has
 * the store too. `modules` are the schema modules the config needs besides.
 */
const migrateStore = async (databaseUrl: string, auth: AdminAuth, { project, modules = {} }: { project?: string; modules?: Parameters<typeof runMigration>[0]['modules'] } = {}) => {
  const projectDir = project ?? (await createProject())
  const dir = path.join(projectDir, 'db/migrations')
  const target = targetOf(auth)
  await runMigration({ projectDir, dir, auth: target, modules, database: undefined, protobaseVersion, newId: randomUUID })
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  await applyMigrations(sql, dir, () => {}, { framework: { target: { snapshot: await readSnapshot(projectDir), auth: target, modules }, protobaseVersion } })
  await sql.end()
  return projectDir
}

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()))
})

afterAll(async () => {
  const sql = maintenance()
  for (const name of databases) await sql.unsafe(`drop database if exists ${name} with (force)`)
  await sql.end()
  await Promise.all(projects.map((project) => rm(project, { recursive: true, force: true })))
})

describe.skipIf(!reachable)("the auth store's steps", () => {
  // The server's startup check of the record of migrations.
  const checkRecord = (auth: AdminAuth) => checkMigrationRecord(plainStoreDb(auth), runtimeModel(auth, {}), protobaseVersion)
  // Each part of a step the store recorded, as `module step` or `module step on target`, sorted.
  const label = ({ module, step, target }: { module: string; step: number; target: string }) => `${module} ${step}${target === module ? '' : ` on ${target}`}`
  const versions = async (databaseUrl: string, table = 'auth_steps') => (await query<{ module: string; step: number; target: string }>(databaseUrl, `select module, step, target from ${table}`)).map(label).sort()
  // Every part of every step of the modules `auth` has on, by the versions of the steps this Protobase ships.
  const everyOf = (auth: AdminAuth) => {
    const on = storeNames(auth).names.modules
    return stepsOfVersions(legacyVersions.map(({ version }) => version))
      .filter(({ module, target }) => on.includes(module) && on.includes(target))
      .map(label)
      .sort()
  }
  // Every feature that keeps something in the store: organizations, the OAuth provider for MCP, personal access tokens,
  // the From addresses of personal mail and device sign-in.
  const personalMail = { personalMail: ['gmail' as const], encryptOAuthTokens: true, socialProviders: { google: { clientId: 'client-1.apps.googleusercontent.com', clientSecret: 'client-secret' } } }
  const allOn = { organizations: { default: { id: 'default', name: 'Default', slug: 'default' }, create: 'everyone' as const }, mcp: true as const, personalAccessTokens: { prefix: 'test_' }, signInDevices: true as const, ...personalMail }
  // An auth with `features` on, over a database of its own.
  const authWith = async (databaseUrl: string, features: Partial<typeof allOn>) => {
    const auth = await buildAuth({ database: new pg.Pool({ connectionString: databaseUrl, max: 2 }), baseURL: 'http://localhost:1', secret, mailer: false, operator: false, signInProviders: [], ...features })
    pools.push(auth.options.database as pg.Pool)
    return auth
  }

  it('brings a fresh store to every step and records it, then has nothing to apply', async () => {
    const databaseUrl = await createDatabase()
    const auth = await authWith(databaseUrl, allOn)
    await expect(checkRecord(auth)).rejects.toThrow(/^The database has no migration recorded in migrations\.history.*`protobase migrate`/)
    const text = (await authSchemaMigration(auth))!
    expect(text).toContain('create table if not exists "auth_steps"')
    expect(text).toContain('drop table if exists "auth_migrations"')
    expect(text).toContain('create table if not exists "user"')
    expect(text).toContain('"platform_sign_in" text not null')
    expect(text).toContain('-- mcp 1 mcp: ')

    await migrateStore(databaseUrl, auth)
    await expect(checkRecord(auth)).resolves.toBeUndefined()
    expect(await versions(databaseUrl)).toEqual(everyOf(auth))
    expect(await authSchemaMigration(auth)).toBeUndefined()
  })

  it('has the tables of the features the app turns on, and only those', async () => {
    const featureSets = [{}, { organizations: allOn.organizations }, { mcp: allOn.mcp }, { personalAccessTokens: allOn.personalAccessTokens }, personalMail, allOn]
    const written = new Map<string, string>()
    for (const features of featureSets) {
      const databaseUrl = await createDatabase()
      const auth = await authWith(databaseUrl, features)
      written.set(Object.keys(features).join(',') || 'none', (await authSchemaMigration(auth))!)
      await migrateStore(databaseUrl, auth)
      await expect(checkRecord(auth)).resolves.toBeUndefined()
      expect(await authSchemaDrift(auth)).toEqual([])
    }
    const none = written.get('none')!
    for (const module of ['organizations', 'mcp', 'personal_access_tokens', 'mail_senders']) expect(none).not.toContain(`-- ${module} 1 `)
    expect(none).not.toContain('last_organization_id')
    expect(written.get('organizations')).toContain('-- organizations 1 organizations, on the tables of auth:')
    expect(written.get('organizations')).not.toContain('personal_access_token')
    expect(written.get('mcp')).toContain('-- mcp 1 mcp:')
    expect(written.get('personalAccessTokens')).toContain('-- personal_access_tokens 1 ')
    expect(written.get('personalMail,encryptOAuthTokens,socialProviders')).toContain('-- mail_senders 5 ')
    expect(written.get(Object.keys(allOn).join(','))).toContain('-- organizations 1 organizations, on the tables of personal_access_tokens:')
  })

  it("names the store's schema, user table, user columns and id type as the app configures them", async () => {
    const databaseUrl = await createDatabase()
    await query(databaseUrl, 'create schema auth')
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 2 })
    pools.push(pool)
    const options = {
      database: { dialect: new PostgresDialect({ pool }), type: 'postgres' as const, schemaName: 'auth' },
      baseURL: 'http://localhost:1',
      secret,
      mailer: false as const,
      operator: false as const,
      signInProviders: [] as const,
      tables: { user: { name: 'people', columns: { email: 'address', two_factor_enabled: 'mfa', last_organization_id: 'last_org' } } },
      users: { metadata: 'meta' },
      generateUserId: 'uuid' as const,
      // Its ids are uuids, the default organization's too.
      organizations: { ...allOn.organizations, default: { id: '00000000-0000-4000-8000-000000000000', name: 'Default', slug: 'default' } },
    }
    const auth = createAuth(options)
    const text = (await authSchemaMigration(auth))!
    expect(text).toContain('create table if not exists "auth"."people" (id uuid default pg_catalog.gen_random_uuid() primary key)')
    expect(text).toContain('references "auth"."people" (id)')
    await migrateStore(databaseUrl, auth)

    await expect(checkRecord(auth)).resolves.toBeUndefined()
    expect(await versions(databaseUrl, 'auth.auth_steps')).toEqual(everyOf(auth))
    expect(await authSchemaDrift(await buildAuth(options))).toEqual([])
    const columns = await query<{ name: string }>(
      databaseUrl,
      `select table_name || '.' || column_name || ' ' || udt_name as name from information_schema.columns where table_schema = 'auth' and (table_name = 'people' and column_name in ('address', 'mfa', 'last_org', 'meta') or table_name = 'session' and column_name = 'user_id') order by 1`,
    )
    expect(columns.map((row) => row.name)).toEqual(['people.address text', 'people.last_org text', 'people.meta jsonb', 'people.mfa bool', 'session.user_id uuid'])
    const made = await createUser(auth, { email: 'root@example.com', password: 'a-long-test-password' })
    expect(made.id).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('applies the steps of a feature turned on later, and a user made with it off works with it on', async () => {
    const databaseUrl = await createDatabase()
    const off = authOn(databaseUrl)
    const project = await migrateStore(databaseUrl, off)
    await createUser(off, { email: 'root@example.com', password: 'a-long-test-password' })
    expect(await query(databaseUrl, "select to_regclass('member') as found")).toEqual([{ found: null }])

    const pool = new pg.Pool({ connectionString: databaseUrl, max: 2 })
    pools.push(pool)
    // Root, there already, becomes a member of the default organization with the role the config names.
    const organizations = { ...allOn.organizations, existingUsersRole: 'sales' }
    const on = await buildAuth({ database: pool, baseURL: 'http://localhost:1', secret, mailer: false, operator: false, signInProviders: [], roles: { sales: 'Sales' }, ...allOn, organizations })
    await expect(checkRecord(on)).rejects.toThrow(/so the server will not start/)
    const text = (await authSchemaMigration(on))!
    expect(text).toContain('-- organizations 1 organizations: ')
    expect(text).toContain('-- organizations 1 organizations, on the tables of auth: ')
    expect(text).not.toContain('-- auth 1 core')
    await migrateStore(databaseUrl, on, { project })
    await expect(checkRecord(on)).resolves.toBeUndefined()
    expect(await authSchemaDrift(on)).toEqual([])
    expect(await query(databaseUrl, 'select last_organization_id from "user"')).toEqual([{ last_organization_id: null }])
    await createOrganization(on, { name: 'Acme', slug: 'acme', owner: 'root@example.com' })
    expect(await query(databaseUrl, 'select o.slug, m.role, m.app_roles from member m join organization o on o.id = m.organization_id order by o.slug')).toEqual([
      { slug: 'acme', role: 'owner', app_roles: ['sales'] },
      { slug: 'default', role: 'member', app_roles: ['sales'] },
    ])
  })

  it('has only the steps the store has not applied', async () => {
    const databaseUrl = await createDatabase()
    const auth = authOn(databaseUrl)
    await migrateStore(databaseUrl, auth)
    // The store as a version of Protobase before the last step left it.
    await query(databaseUrl, `drop table passkey; delete from auth_steps where module = 'passkeys'`)

    const text = (await authSchemaMigration(auth))!
    expect(text).not.toContain('create table if not exists "user"')
    expect(text).not.toContain('create table if not exists "auth_steps"')
    expect(text).toContain('-- passkeys 1 passkeys: ')
    await applyText(databaseUrl, text)
    await expect(checkRecord(auth)).resolves.toBeUndefined()
    expect(await versions(databaseUrl)).toEqual(everyOf(auth))
  })

  it('refuses a step whose check fails before it changes anything, naming the rows to fix by hand', async () => {
    const databaseUrl = await createDatabase()
    const auth = authOn(databaseUrl)
    await migrateStore(databaseUrl, auth)
    // The store before the step that makes one account per provider and account id, with one such account twice.
    await query(
      databaseUrl,
      `drop index account_provider_id_account_id_uidx, account_provider_id_single_subject_user_id_uidx; alter table account drop column single_subject_user_id; delete from auth_steps where module = 'auth' and step = 2`,
    )
    await query(databaseUrl, `insert into "user" (id, name, email, email_verified) values ('u1', 'Root', 'root@example.com', true)`)
    await query(databaseUrl, `insert into account (id, account_id, provider_id, user_id, updated_at) values ('a1', 's1', 'idp', 'u1', now()), ('a2', 's1', 'idp', 'u1', now())`)

    const text = (await authSchemaMigration(auth))!
    expect(text).toContain('-- auth 2 account_keys: ')
    await expect(applyText(databaseUrl, text)).rejects.toThrow(/more than one account for a provider and account id: idp s1 \(accounts a1, a2\)\. Keep one of each in a migration of the project's own written before this one/)
    expect(await versions(databaseUrl)).toEqual(everyOf(auth).filter((part) => part !== 'auth 2'))
  })

  it("puts each From address entered before on its owner's one Gmail connection, and on none when they have none or several", async () => {
    const databaseUrl = await createDatabase()
    const auth = await authWith(databaseUrl, personalMail)
    await migrateStore(databaseUrl, auth)
    // The store before the step that puts each From address on a connection, with the one key per person and address.
    await query(
      databaseUrl,
      `drop index mail_sender_connection_address_uidx, mail_sender_user_address_idx;
alter table mail_sender drop column connection_id, drop column address_key, drop column typed_at, drop column listed_at, drop column provider_state, drop column provider_state_read_at, drop column removed_at;
alter table mail_sender add unique (user_id, address);
delete from auth_steps where module = 'mail_senders' and step = 3`,
    )
    const send = 'https://www.googleapis.com/auth/gmail.send'
    await query(databaseUrl, `insert into "user" (id, name, email, email_verified) values ('one', 'One', 'one@example.com', true), ('none', 'None', 'none@example.com', true), ('two', 'Two', 'two@example.com', true), ('signin', 'Sign-in', 'signin@example.com', true)`)
    await query(
      databaseUrl,
      `insert into account (id, account_id, provider_id, user_id, scope, updated_at) values
  ('one-gmail', 's1', 'google', 'one', 'openid,email,${send}', now()),
  ('two-a', 's2', 'google', 'two', '${send}', now()),
  ('two-b', 's3', 'google', 'two', 'openid ${send}', now()),
  ('signin-google', 's4', 'google', 'signin', 'openid,email,profile', now())`,
    )
    await query(
      databaseUrl,
      `insert into mail_sender (id, user_id, address, name, shared, signature, is_default, created_at) values
  ('m1', 'one', 'billing@acme.example', 'Acme billing', false, null, true, '2026-10-01'),
  ('m2', 'one', 'sales@acme.example', null, false, 'Bye', false, '2026-10-02'),
  ('m3', 'none', 'none@acme.example', null, false, null, false, '2026-10-03'),
  ('m4', 'two', 'two@acme.example', null, false, null, false, '2026-10-04'),
  ('m5', 'signin', 'signin@acme.example', null, false, null, false, '2026-10-05')`,
    )

    const text = (await authSchemaMigration(auth))!
    expect(text).toContain('-- mail_senders 3 sender_address_evidence: ')
    await applyText(databaseUrl, text)
    await expect(checkRecord(auth)).resolves.toBeUndefined()

    const rows = await query<{ id: string; connection_id: string | null; address_key: string; name: string | null; signature: string | null; is_default: boolean; typed_at: Date; listed_at: Date | null; provider_state: string | null }>(
      databaseUrl,
      `select id, connection_id, address_key, name, signature, is_default, typed_at, listed_at, provider_state from mail_sender order by id`,
    )
    expect(rows).toEqual([
      { id: 'm1', connection_id: 'one-gmail', address_key: 'billing@acme.example', name: 'Acme billing', signature: null, is_default: true, typed_at: new Date('2026-10-01'), listed_at: null, provider_state: null },
      { id: 'm2', connection_id: 'one-gmail', address_key: 'sales@acme.example', name: null, signature: 'Bye', is_default: false, typed_at: new Date('2026-10-02'), listed_at: null, provider_state: null },
      { id: 'm3', connection_id: null, address_key: 'none@acme.example', name: null, signature: null, is_default: false, typed_at: new Date('2026-10-03'), listed_at: null, provider_state: null },
      { id: 'm4', connection_id: null, address_key: 'two@acme.example', name: null, signature: null, is_default: false, typed_at: new Date('2026-10-04'), listed_at: null, provider_state: null },
      { id: 'm5', connection_id: null, address_key: 'signin@acme.example', name: null, signature: null, is_default: false, typed_at: new Date('2026-10-05'), listed_at: null, provider_state: null },
    ])
    // One address per connection now, not per person: the old key is gone, so one person may have it on two connections.
    await query(databaseUrl, `insert into mail_sender (id, user_id, connection_id, address, shared, is_default, created_at) values ('m6', 'two', 'two-a', 'two@acme.example', false, false, now()), ('m7', 'two', 'two-b', 'two@acme.example', false, false, now())`)
    await expect(query(databaseUrl, `insert into mail_sender (id, user_id, connection_id, address, shared, is_default, created_at) values ('m8', 'two', 'two-a', ' TWO@acme.example', false, false, now())`)).rejects.toThrow(/mail_sender_connection_address_uidx/)
  })

  // A store an earlier Protobase made by comparing its tables with Better Auth's: organizations on, MCP off, a user in it.
  const earlierStore = async () => {
    const databaseUrl = await createDatabase()
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 2 })
    pools.push(pool)
    const options = { database: pool, baseURL: 'http://localhost:1', secret, mailer: false as const, operator: false as const, signInProviders: [] as const, organizations: allOn.organizations }
    await (await getMigrations(createAuth(options).options)).runMigrations()
    await query(databaseUrl, `insert into "user" (id, name, email, email_verified) values ('u1', 'Root', 'root@example.com', true)`)
    return { databaseUrl, auth: createAuth(options) }
  }

  it('adopts a store an earlier Protobase made, once: the steps it matches are recorded, the others applied', async () => {
    const { databaseUrl, auth } = await earlierStore()
    const text = (await authSchemaMigration(auth))!
    expect(text).toContain('adopted: 1 core, 2 two_factor, 3 passkeys, 4 sign_in_policy, 5 staff_sign_in, 6 organizations')
    expect(text).not.toContain('create table if not exists "user"')
    // MCP and device sign-in are off, so their tables stay out.
    expect(text).not.toContain('-- mcp 1 mcp: ')
    expect(text).not.toContain('-- platform_devices 1 platform_devices: ')

    await applyText(databaseUrl, text)
    expect(await versions(databaseUrl)).toEqual(everyOf(auth))
    expect(await query(databaseUrl, 'select email from "user"')).toEqual([{ email: 'root@example.com' }])
    expect(await authSchemaMigration(auth)).toBeUndefined()

    // Made from this store, the statements stop on a database whose store lacks a table they adopt, changing nothing.
    const other = await earlierStore()
    await query(other.databaseUrl, 'drop table passkey')
    await expect(applyText(other.databaseUrl, text)).rejects.toThrow(/does not match the migrations this file adopts: it lacks passkey\.aaguid, passkey\.backed_up, /)
    expect(await query(other.databaseUrl, "select to_regclass('auth_steps') as found")).toEqual([{ found: null }])
  })

  it('refuses to adopt a store that matches no version, naming what differs', async () => {
    const { databaseUrl, auth } = await earlierStore()
    await query(databaseUrl, 'alter table passkey drop column rp_id; alter table jwks alter column alg type integer using null')
    await expect(authSchemaMigration(auth)).rejects.toThrow(
      /^The auth store an earlier Protobase made matches none of its migrations' versions: 1 core has jwks\.alg as int4, not text; 3 passkeys lacks passkey\.rp_id\.$/,
    )
    expect(await query(databaseUrl, "select nspname from pg_namespace where nspname = 'protobase_auth_adoption'")).toEqual([])
  })

  it('drops the former record of versions of a store Protobase 0.130 left, once', async () => {
    const databaseUrl = await createDatabase()
    const auth = authOn(databaseUrl)
    await migrateStore(databaseUrl, auth)
    const versionRecord = 'create table auth_migrations (version integer primary key, name text not null, applied_at timestamptz default current_timestamp not null)'
    await query(databaseUrl, `delete from auth_steps where module = 'auth' and step = 6; ${versionRecord}`)

    const text = (await authSchemaMigration(auth))!
    expect(text.match(/^-- \w+ \d+ \w+/gm)).toEqual(['-- auth 6 drop_version_record'])
    await query(databaseUrl, text)
    expect(await query(databaseUrl, "select to_regclass('auth_migrations') is null as gone")).toEqual([{ gone: true }])
    await expect(checkRecord(auth)).resolves.toBeUndefined()
    expect(await versions(databaseUrl)).toEqual(everyOf(auth))
  })

  // The store of `auth` at versions 1 to 17, the last 0.127.5 shipped: the parts those versions made, applied, and
  // recorded in auth_migrations alone, made as 0.127.5 made it.
  const storeOf0127 = async (databaseUrl: string, auth: AdminAuth) => {
    const released = legacyVersions.filter(({ version }) => version <= 17)
    const parts = new Set(stepsOfVersions(released.map(({ version }) => version)).map(label))
    const sections = (await authSchemaMigration(auth))!.split(/\n\n(?=-- )/)
    // Each part's statements record it in auth_steps, so the record they start with stays until they ran.
    const older = sections.filter((section) => {
      const part = section.match(/^-- (\w+) (\d+) \w+(?:, on the tables of (\w+))?:/)
      if (!part) return true
      const [, module, step, target] = part
      return parts.has(label({ module: module!, step: Number(step), target: target ?? module! }))
    })
    await applyText(
      databaseUrl,
      `${older.join('\n\n')}
      drop table auth_steps;
      create table auth_migrations (version integer primary key, name text not null, applied_at timestamptz default current_timestamp not null);
      insert into auth_migrations (version, name) values ${released.map(({ version, name }) => `(${version}, '${name}')`).join(', ')}`,
    )
  }

  it('brings a store Protobase 0.127.5 left, recording versions alone, straight to every step', async () => {
    const databaseUrl = await createDatabase()
    const auth = await authWith(databaseUrl, allOn)
    await storeOf0127(databaseUrl, auth)

    const text = (await authSchemaMigration(auth))!
    expect(text.match(/^-- \w+ \d+ \w+/gm)).toEqual([
      '-- auth 6 drop_version_record',
      '-- auth 7 token_revocations',
      '-- auth 7 token_revocations',
      '-- auth 8 organization_revocations',
      '-- auth 8 organization_revocations',
      '-- auth 9 session_sign_ins',
      '-- auth 10 revocation_transactions',
      '-- organizations 3 default_organization',
      '-- organizations 3 default_organization',
      '-- mcp 2 session_audiences',
    ])
    await applyText(databaseUrl, text)
    expect(await query(databaseUrl, "select to_regclass('auth_migrations') is null as gone")).toEqual([{ gone: true }])
    expect(await versions(databaseUrl)).toEqual(everyOf(auth))
    expect(await authSchemaMigration(auth)).toBeUndefined()
  })

  // An older bundle whose config has `organizations`, served at this release.
  const bundleWith = async (bundle: string, organizations: unknown) => {
    const manifest = { version: 3, protobase: '0.127.5', builtAt: 1_800_000_000_000, server: 'protobase.config.js', public: 'public', spa: 'index.html', api: ['/api'], theme: 'protobase.theme.css', shell: { protobase: '0.127.5', paths: ['/index.html'], builtAt: 1_700_000_000_000 }, icons: { favicon: false, png: [] }, native: {}, changes: { resources: {} }, access: '00'.repeat(32) }
    await writeFile(path.join(bundle, manifestFile), JSON.stringify(manifest))
    const config = { url: 'http://localhost:1', secret, auth: { ...storeAuth, organizations } }
    await writeFile(path.join(bundle, 'protobase.config.js'), `export const own = { config: ${JSON.stringify(config)}, label: 'app', files: { functions: {}, modules: {} } }\nexport const extensions = []\nexport const packages = {}\n`)
    return path.join(bundle, 'protobase.config.js')
  }

  // A store as 0.127.5 left it with organizations on and one organization, brought to this release by a bundle whose
  // config enables organizations explicitly and leaves out its default organization.
  const upgradedWithoutDefault = async () => {
    const databaseUrl = await createDatabase()
    await storeOf0127(databaseUrl, await authWith(databaseUrl, { organizations: allOn.organizations }))
    await query(databaseUrl, "insert into organization (id, name, slug, created_at) values ('1', 'ERP', 'erp', now())")
    const bundle = await createProject()
    await bundleWith(bundle, { enabled: true })
    await migrateRelease(bundle, { DATABASE_URL: databaseUrl }, () => {}, false)
    return { databaseUrl, bundle }
  }

  const mainOrganization = { id: 'main', name: 'Main', slug: 'main' }

  it('brings an app of 0.127.5 that explicitly enables organizations through migrate-release and serves it', async () => {
    const { databaseUrl, bundle } = await upgradedWithoutDefault()
    expect(await query(databaseUrl, 'select id from organization')).toEqual([{ id: '1' }])
    const server = await startServe({ config: await loadBundle(path.join(bundle, 'protobase.config.js')), env: { port: 0, databaseUrl, requestLog: false, filesCleanupMinutes: 0, runJobs: false, startupChecks: true, trustedProxies: [] } })
    await server.close()
  })

  it.each([
    { organizations: true, problem: 'auth.organizations: Expected an object.' },
    { organizations: { create: 'admins' }, problem: 'auth.organizations.enabled: Required. Expected true or false.' },
  ])('refuses obsolete organization settings before upgrading the database', async ({ organizations, problem }) => {
    const databaseUrl = await createDatabase()
    await storeOf0127(databaseUrl, await authWith(databaseUrl, { organizations: allOn.organizations }))
    const before = await query(databaseUrl, 'select version, name from auth_migrations order by version')
    const bundle = await createProject()
    await bundleWith(bundle, organizations)

    await expect(migrateRelease(bundle, { DATABASE_URL: databaseUrl }, () => {}, false)).rejects.toThrow(
      `app · ${problem} For example, write { enabled: true }.`,
    )
    expect(await query(databaseUrl, 'select version, name from auth_migrations order by version')).toEqual(before)
    expect(await query(databaseUrl, "select to_regclass('auth_steps') as steps, to_regclass('migrations.history') as history")).toEqual([{ steps: null, history: null }])
  })

  it('makes the default organization a config names after such an upgrade, once, with organizations on or off', async () => {
    for (const enabled of [true, false]) {
      const { databaseUrl } = await upgradedWithoutDefault()
      // Another bundle, as a config module is imported once per path.
      const bundle = await createProject()
      await bundleWith(bundle, { enabled, default: mainOrganization })
      await migrateRelease(bundle, { DATABASE_URL: databaseUrl }, () => {}, false)
      expect(await query(databaseUrl, 'select id from organization order by id')).toEqual([{ id: '1' }, { id: 'main' }])
      expect(await query(databaseUrl, "select count(*)::int as members from member where organization_id = 'main'")).toEqual([{ members: 0 }])
      const planned: string[] = []
      await migrateRelease(bundle, { DATABASE_URL: databaseUrl }, (text) => planned.push(text), true)
      expect(planned.join('')).not.toContain('The default organization, which organizations were on without')
    }
  })

  it('refuses a store a newer Protobase migrated', async () => {
    const databaseUrl = await createDatabase()
    const auth = authOn(databaseUrl)
    await migrateStore(databaseUrl, auth)
    await query(databaseUrl, "insert into auth_steps (module, step, target) values ('auth', 99, 'auth')")
    await expect(authSchemaMigration(auth)).rejects.toThrow("The auth store records step 99 of auth, which this version of Protobase does not ship; upgrade Protobase")
  })

  it('compares the tables only in the development check, which names what drifted', async () => {
    const databaseUrl = await createDatabase()
    const auth = authOn(databaseUrl)
    await migrateStore(databaseUrl, auth)
    await query(databaseUrl, 'alter table passkey drop column rp_id')
    await expect(checkRecord(auth)).resolves.toBeUndefined()
    expect(await authSchemaDrift(auth)).toEqual(['lacks the column passkey.rp_id'])
  })

  it('checks without writing: it works on a read-only connection', async () => {
    const databaseUrl = await createDatabase()
    await migrateStore(databaseUrl, authOn(databaseUrl))
    const readOnly = authOn(databaseUrl, { options: '-c default_transaction_read_only=on' })
    await expect(checkRecord(readOnly)).resolves.toBeUndefined()
  })

  it.each([true, false])('retires the logout trigger when a release turns the last job off and restores it once (keep MCP: %s)', async (keepMcp) => {
    const databaseUrl = await createDatabase()
    const release = async (provider: boolean) => {
      const tables = { session_audience: { name: 'origins$$', columns: { audience: "site's name" } } }
      const auth = provider || keepMcp ? { ...storeAuth, tables, mcp: true as const, ...(provider && { openIdProvider: true as const }) } : false
      const project = await migrationProject(servedConfig({ url: 'http://localhost:1', secret, assistant: false, auth }), databaseUrl)
      try {
        expect(Boolean(project.modules.jobs)).toBe(provider)
        const steps = await releaseSteps(project)
        await applyText(databaseUrl, steps.map(({ sql }) => sql).join('\n'))
        expect(await releaseSteps(project)).toEqual([])
      } finally {
        await project.close()
      }
    }
    await release(true)
    await query(databaseUrl, `insert into "user" (id, name, email, email_verified) values ('ana', 'Ana', 'ana@example.com', true)`)
    await query(databaseUrl, `insert into session (id, expires_at, token, updated_at, user_id)
      values ('one', now() + interval '1 day', 't1', now(), 'ana'), ('two', now() + interval '1 day', 't2', now(), 'ana')`)
    await query(databaseUrl, `insert into "origins$$" (session_id, "site's name", subject, created_at)
      values ('one', 'https://app.example.com', 'one', now()), ('two', 'https://app.example.com', 'two', now())`)
    await release(false)
    expect(await query(databaseUrl, "delete from session where id = 'one' returning id")).toEqual([{ id: 'one' }])
    expect(await query(databaseUrl, "select name from jobs.job")).toEqual([])
    await release(true)
    expect(await query(databaseUrl, "delete from session where id = 'two' returning id")).toEqual([{ id: 'two' }])
    expect(await query(databaseUrl, "select data->>'sub' as subject from jobs.job where name = 'protobase.backchannel-logout'")).toEqual([{ subject: 'two' }])
  })

  it('migrates the queue and starts a separate worker for a provider with no other jobs', async () => {
    const databaseUrl = await createDatabase()
    const config = servedConfig({ url: 'http://localhost:1', secret, assistant: false, auth: { openIdProvider: true } })
    const modules = await configModules(config)
    const project = await migrationProject(config, databaseUrl)
    try {
      expect(project.modules).toEqual(modules)
      await migrateStore(databaseUrl, project.auth!, { modules })
    } finally {
      await project.close()
    }
    const worker = await startWorker({ config, databaseUrl })
    try {
      expect(worker.jobs).toBe(1)
      expect(await query(databaseUrl, "select name from jobs.queue where name = 'protobase.backchannel-logout'")).toEqual([{ name: 'protobase.backchannel-logout' }])
    } finally {
      await worker.stop()
    }
  })

  it('keeps protobase serve from starting while the store is behind', async () => {
    const databaseUrl = await createDatabase()
    const config = servedConfig({ url: 'http://localhost:1', secret, auth: storeAuth, authenticate: () => Promise.reject(unauthorized('no')) })
    await expect(startServe({ config, env: { port: 0, databaseUrl, requestLog: false, filesCleanupMinutes: 0, runJobs: true, startupChecks: true, trustedProxies: [] } })).rejects.toThrow(/^The database has no migration recorded in migrations\.history/)
  })
})

// The routes that read tables, the API, the Supabase-compatible endpoints, realtime and MCP, read the app's resources
// only, so the store is kept from all of them by refusing a resource over any of its tables.
describe.skipIf(!reachable)('the auth store and the app\'s resources', () => {
  const over = (table: string) => resource(table.replace('.', '_')).table(table).fields({ id: f.text() }).primaryKey((r) => r.id).toModel()
  // A migrated store in `schemaName`, or the search path, and the app's own table `orders`.
  const migrated = async ({ schemaName, userTable }: { schemaName?: string; userTable?: string } = {}) => {
    const databaseUrl = await createDatabase()
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 2 })
    pools.push(pool)
    if (schemaName) await pool.query(`create schema if not exists ${schemaName}`)
    const database = schemaName ? { dialect: new PostgresDialect({ pool }), type: 'postgres' as const, schemaName } : pool
    const auth = createAuth({ database, baseURL: 'http://localhost:1', secret, mailer: false, operator: false, signInProviders: [], ...(userTable && { tables: { user: { name: userTable } } }) })
    // With the limits schema sign-in counts its tries in, which the config needs too.
    await migrateStore(databaseUrl, auth, { modules: { limits: noInput } })
    await pool.query('create table orders (id text primary key)')
    const db = new Kysely<any>({ dialect: new PostgresDialect({ pool }) })
    return { databaseUrl, auth, db }
  }

  it('refuses a resource over any table of a store in the search path, and takes the app\'s own', async () => {
    const { auth, db } = await migrated({ userTable: 'people' })
    await expect(checkResourcesOutsideAuthStore(db, [over('orders')], auth)).resolves.toBeUndefined()
    for (const table of ['people', 'session', 'passkey', 'staff_sign_in', 'auth_steps', 'public.jwks']) {
      await expect(checkResourcesOutsideAuthStore(db, [over('orders'), over(table)], auth)).rejects.toThrow(/Resources over the auth store's tables, which hold password hashes, sessions and tokens: \w+ \(public\.\w+\)/)
    }
  })

  it('refuses a resource over a table of a store in its own schema, and takes a table of the same name elsewhere', async () => {
    const { auth, db } = await migrated({ schemaName: 'auth' })
    await db.schema.createTable('session').addColumn('id', 'text', (column) => column.primaryKey()).execute()
    await expect(checkResourcesOutsideAuthStore(db, [over('session'), over('public.session')], auth)).resolves.toBeUndefined()
    await expect(checkResourcesOutsideAuthStore(db, [over('auth.user')], auth)).rejects.toThrow('auth_user (auth.user)')
  })

  // A user view over another system's users, as on a Supabase database: the key table holds every password hash.
  it('refuses a resource over the key table under a user view, as over the view and the store', async () => {
    const databaseUrl = await createDatabase()
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 2 })
    pools.push(pool)
    await pool.query('create schema app_auth; create schema auth; create table auth.users (id uuid primary key, email text, encrypted_password text)')
    const users = { keyTable: { schema: 'auth', table: 'users' } }
    const auth = createAuth({ database: { dialect: new PostgresDialect({ pool }), type: 'postgres', schemaName: 'app_auth' }, baseURL: 'http://localhost:1', secret, mailer: false, operator: false, signInProviders: [], generateUserId: 'uuid', tables: { user: { name: 'users' } }, users })
    await pool.query((await authSchemaMigration(auth))!)
    await pool.query('create view app_auth.users as select id, email from auth.users; create table orders (id text primary key)')
    const db = new Kysely<any>({ dialect: new PostgresDialect({ pool }) })
    await expect(checkResourcesOutsideAuthStore(db, [over('orders')], auth)).resolves.toBeUndefined()
    for (const table of ['auth.users', 'app_auth.users', 'app_auth.account']) {
      await expect(checkResourcesOutsideAuthStore(db, [over('orders'), over(table)], auth)).rejects.toThrow(`${table.replace('.', '_')} (${table})`)
    }
  })

  it('keeps protobase serve from starting with a resource over the store', async () => {
    // In the schema the served config names, so the record of migrations has the store the server reads.
    const { databaseUrl } = await migrated({ schemaName: 'public' })
    const session = resource('session').table('session').fields({ id: f.text() }).primaryKey((r) => r.id)
    const config = servedConfig({ config: { session }, url: 'http://localhost:1', secret, auth: storeAuth, authenticate: () => Promise.reject(unauthorized('no')) })
    await expect(startServe({ config, env: { port: 0, databaseUrl, requestLog: false, filesCleanupMinutes: 0, runJobs: true, startupChecks: true, trustedProxies: [] } })).rejects.toThrow(/Resources over the auth store's tables.*session \(public\.session\)/)
  })
})

// The migrate step of the examples and presets, `protobase migrate`, in a project of its own with migrations the test writes.
describe.skipIf(!reachable)("a project's migrate step", () => {
  const scratchDir = path.join(root, 'tests/apps/scratch')
  let projectDir: string

  beforeAll(async () => {
    // Inside the scratch example, so the command resolves the same packages.
    projectDir = path.join(scratchDir, `.migrate-test-${randomBytes(4).toString('hex')}`)
    await mkdir(path.join(projectDir, 'db/migrations'), { recursive: true })
    await writeFile(path.join(projectDir, 'protobase.config.ts'), "export default { url: 'http://localhost:1', auth: false }\n")
  })
  afterAll(() => rm(projectDir, { recursive: true, force: true }))

  const migrations = async (files: Record<string, string>) => {
    const dir = path.join(projectDir, 'db/migrations')
    await rm(dir, { recursive: true, force: true })
    await mkdir(dir)
    for (const [name, text] of Object.entries(files)) await writeFile(path.join(dir, name), text)
  }
  const migrate = (databaseUrl: string) => run([bin, 'migrate'], projectDir, { DATABASE_URL: databaseUrl })
  const state = async (databaseUrl: string) => {
    const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
    // A failed first run rolls back the bookkeeping table too.
    const [found] = await sql<{ exists: boolean }[]>`select to_regclass('migrations.applied') is not null as exists`
    const applied = found!.exists ? (await sql`select name from migrations.applied order by name`).map((row) => row.name) : []
    const tables = (await sql`select table_name from information_schema.tables where table_schema = 'public' and table_name like 'shop_%' order by 1`).map((row) => row.table_name)
    await sql.end()
    return { applied, tables }
  }

  it('applies the pending migrations in one transaction: a failing one leaves the database as it was', async () => {
    const databaseUrl = await createDatabase()
    await migrations({ '001_shop.sql': 'create table shop_items (id int primary key);', '002_auth.sql': 'create table shop_broken (id int primary key, nope nonexistent_type);' })
    const failed = await migrate(databaseUrl)
    expect(failed.status).not.toBe(0)
    expect(await state(databaseUrl)).toEqual({ applied: [], tables: [] })

    await migrations({ '001_shop.sql': 'create table shop_items (id int primary key);', '002_auth.sql': 'create table shop_orders (id int primary key);' })
    const applied = await migrate(databaseUrl)
    expect(applied.stderr).toBe('')
    expect(applied.stdout).toBe('applying 001_shop.sql\napplying 002_auth.sql\napplied 2 migrations\n')
    expect(await state(databaseUrl)).toEqual({ applied: ['001_shop.sql', '002_auth.sql'], tables: ['shop_items', 'shop_orders'] })
    expect((await migrate(databaseUrl)).stdout).toBe('the database is up to date\n')
  }, 120_000)

  it('refuses a second run while one runs, so each migration is applied once', async () => {
    const databaseUrl = await createDatabase()
    await migrations({ '001_shop.sql': 'create table shop_items (id int primary key); select pg_sleep(3);' })
    const [first, second] = await Promise.all([migrate(databaseUrl), migrate(databaseUrl)])
    expect([first.status, second.status].sort()).toEqual([0, 1])
    expect(first.stdout + second.stdout).toBe('applying 001_shop.sql\napplied 1 migrations\n')
    expect(first.stderr + second.stderr).toContain(lockTaken)
    expect(await state(databaseUrl)).toEqual({ applied: ['001_shop.sql'], tables: ['shop_items'] })
  }, 120_000)
})
