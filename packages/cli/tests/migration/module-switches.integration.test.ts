import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PostgresDialect } from 'kysely'
import pg from 'pg'
import postgres from 'postgres'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { createUser, setUserBanned, setUserRole, type AdminAuth } from '@protobase/server'
import { checkMigrationRecord, limitsSchemaSql } from '@protobase/server/internal/migrations'
import { betterAuthAuthenticator, buildAuth, createAuth, organizationsInput, plainStoreDb, runtimeModel, settingsStoreNames, storeNames } from '@protobase/server/internal'
import { applyMigrations } from '../../src/migration/apply-migrations'
import { trialContractions } from '../../src/migration/older-code/trial'
import type { AuthTarget } from '../../src/migration/snapshot/auth-target'
import { recordMigration, type MigrationRun, type MigrationWritten } from '../../src/migration/snapshot/run-migration'
import { readSnapshot } from '../../src/migration/snapshot/snapshot-file'
import { databaseReachable, testDatabaseUrl } from '../support/database'
import { withDatabase } from '../support/serve-process'

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 })

// A module turned off and on again on a real database: personal access tokens, whose rows act for people again.

const url = testDatabaseUrl()
const reachable = await databaseReachable(url)
const maintenance = () => postgres(withDatabase(url, 'postgres'), { max: 1, onnotice: () => {} })
const origin = 'http://localhost:1'
const secret = 'integration-test-secret-integration-test'
const prefix = 'app_'

const databases: string[] = []
const dirs: string[] = []
const pools: pg.Pool[] = []

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()))
})

afterAll(async () => {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })))
  const sql = maintenance()
  for (const name of databases) await sql.unsafe(`drop database if exists ${name} with (force)`)
  await sql.end()
})

const createDatabase = async () => {
  const name = `protobase_modules_${randomBytes(4).toString('hex')}`
  const sql = maintenance()
  await sql.unsafe(`create database ${name}`)
  await sql.end()
  databases.push(name)
  return withDatabase(url, name)
}

// The app's auth over the database, with personal access tokens and device sign-in on or off.
const authOf = (databaseUrl: string, tokens: boolean, devices = false) => {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 2 })
  pools.push(pool)
  return createAuth({ database: pool, baseURL: origin, secret, mailer: false, operator: false, signInProviders: [], roles: { sales: 'Sales', support: 'Support' }, ...(tokens && { personalAccessTokens: { prefix } }), ...(devices && { signInDevices: true }) })
}

// The device sign-in tables the database has.
const deviceTables = async (databaseUrl: string) => {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  try {
    const rows = await sql<{ name: string }[]>`select table_name as name from information_schema.tables where table_name in ('refused_account', 'device_session') order by 1`
    return rows.map(({ name }) => name)
  } finally {
    await sql.end()
  }
}

// A project, with the auth store its config asked for when `protobase migration` last ran.
type Project = { projectDir: string; dir: string; auth?: AuthTarget }

const project = async (): Promise<Project> => {
  const projectDir = await mkdtemp(path.join(tmpdir(), 'protobase-modules-'))
  dirs.push(projectDir)
  return { projectDir, dir: path.join(projectDir, 'db/migrations') }
}

// `protobase migration` for `target`, with the database's rows counted when `database` is set.
const migrationFor = (where: Project, target: AuthTarget, run: Partial<MigrationRun> = {}) => {
  where.auth = target
  return recordMigration({ projectDir: where.projectDir, dir: where.dir, auth: target, modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: randomUUID, ...run })
}

// `protobase migration` for `auth`.
const migration = (where: Project, auth: AdminAuth, run: Partial<MigrationRun> = {}) => migrationFor(where, { names: storeNames(auth), organizationsOn: false, organizations: undefined }, run)

// The framework's steps a run of `protobase migration` recorded.
const stepsOf = ({ change }: MigrationWritten) => change!.tables.map(({ text }) => text).join('\n')

// `protobase migrate`, with `--force` or without: the project's files and the framework's steps its snapshot records.
const migrate = async (databaseUrl: string, where: Project, force = false) => {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  try {
    const framework = { target: { snapshot: await readSnapshot(where.projectDir), auth: where.auth, modules: {} }, protobaseVersion: '1.0.0' }
    return await applyMigrations(sql, where.dir, () => {}, { force, framework })
  } finally {
    await sql.end()
  }
}

const count = async (databaseUrl: string, table: string) => {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  try {
    const [row] = await sql.unsafe<{ rows: number }[]>(`select count(*)::int as rows from ${table}`)
    return row!.rows
  } finally {
    await sql.end()
  }
}

// Ana's personal access token, made on her account page as `sales`.
const tokenOf = async (auth: AdminAuth) => {
  await createUser(auth, { email: 'root@example.com', password: 'a-long-test-password' })
  await createUser(auth, { email: 'ana@example.com', password: 'a-long-test-password', role: 'sales' })
  const headers = { 'content-type': 'application/json', origin }
  const signedIn = await auth.handler(new Request(`${origin}/api/auth/sign-in/email`, { method: 'POST', headers, body: JSON.stringify({ email: 'ana@example.com', password: 'a-long-test-password' }) }))
  expect(signedIn.status).toBe(200)
  const cookie = signedIn.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ')
  const created = await auth.handler(new Request(`${origin}/api/auth/account/personal-access-tokens/create`, { method: 'POST', headers: { ...headers, cookie }, body: JSON.stringify({ name: 'Weekly invoices' }) }))
  expect(created.status, await created.clone().text()).toBe(200)
  return ((await created.json()) as { token: string }).token
}

// The session the token stands for, or the status it is refused with.
const sessionOf = async (auth: AdminAuth, token: string) =>
  Promise.resolve(betterAuthAuthenticator({ auth })(new Request(`${origin}/api/v1/things`, { headers: { authorization: `Bearer ${token}` } }))).then(
    (session) => session.user.roles,
    (error: { status?: number }) => error.status,
  )

describe.skipIf(!reachable)('device sign-in turned on', () => {
  it('has no tables until the config turns it on, then writes its step and makes both', async () => {
    const databaseUrl = await createDatabase()
    const where = await project()
    await migration(where, authOf(databaseUrl, false))
    await migrate(databaseUrl, where)
    expect(await deviceTables(databaseUrl)).toEqual([])

    const on = authOf(databaseUrl, false, true)
    await expect(checkMigrationRecord(plainStoreDb(on), runtimeModel(on, {}), '1.0.0')).rejects.toThrow(/so the server will not start/)
    expect(stepsOf(await migration(where, on))).toContain('-- platform_devices 1 platform_devices: ')
    await migrate(databaseUrl, where)
    expect(await deviceTables(databaseUrl)).toEqual(['device_session', 'refused_account'])
    await expect(checkMigrationRecord(plainStoreDb(on), runtimeModel(on, {}), '1.0.0')).resolves.toBeUndefined()
  })
})

describe.skipIf(!reachable)('a sign-in module turned off and on again', () => {
  it('keeps its tables and rows, refuses them back without --force, and its tokens act again only as their user stands now', async () => {
    const databaseUrl = await createDatabase()
    const where = await project()
    const on = authOf(databaseUrl, true)
    await migration(where, on)
    await migrate(databaseUrl, where)
    // The limits schema sign-in counts its tries in, which the migration here leaves to the app's config.
    const limits = postgres(databaseUrl, { max: 1, onnotice: () => {} })
    await limits.unsafe(limitsSchemaSql())
    await limits.end()
    const token = await tokenOf(on)
    expect(await sessionOf(on, token)).toEqual(['sales'])

    // Off, kept: the server starts without the module, and its rows stay.
    const off = authOf(databaseUrl, false)
    await expect(checkMigrationRecord(plainStoreDb(off), runtimeModel(off, {}), '1.0.0')).rejects.toThrow(/so the server will not start/)
    await migration(where, off, { off: 'keep' })
    await migrate(databaseUrl, where)
    await expect(checkMigrationRecord(plainStoreDb(off), runtimeModel(off, {}), '1.0.0')).resolves.toBeUndefined()
    expect(await count(databaseUrl, 'personal_access_token')).toBe(1)
    await setUserRole(off, { email: 'ana@example.com', role: 'support' })

    // On again: refused while the kept table holds a row, in the CLI and in the file, and let through with --force.
    const again = authOf(databaseUrl, true)
    await expect(migration(where, again, { database: { url: databaseUrl, parts: [], contractions: (sections) => trialContractions(databaseUrl, sections), readModule: async () => undefined } })).rejects.toThrow(
      'personal_access_tokens is on again while its kept tables hold rows: personal_access_token 1. Delete them in a migration of the project\'s own first, or bring them back: pass --force to record it, and apply it with `protobase migrate --force`',
    )
    const written = await migration(where, again, { database: { url: databaseUrl, parts: [], contractions: (sections) => trialContractions(databaseUrl, sections), readModule: async () => undefined }, force: true })
    expect(stepsOf(written)).toContain('-- personal_access_tokens on again:')
    await expect(migrate(databaseUrl, where)).rejects.toThrow('The personal_access_tokens module was kept while off, and its tables still hold rows: personal_access_token 1.')
    expect(await migrate(databaseUrl, where, true)).toEqual([])
    await expect(checkMigrationRecord(plainStoreDb(again), runtimeModel(again, {}), '1.0.0')).resolves.toBeUndefined()

    // The token carries `sales`, which Ana no longer holds; once she does again, it acts, until she is banned or it expires.
    expect(await sessionOf(again, token)).toBe(401)
    await setUserRole(again, { email: 'ana@example.com', role: 'sales' })
    expect(await sessionOf(again, token)).toEqual(['sales'])
    await setUserBanned(again, { email: 'ana@example.com', banned: true })
    expect(await sessionOf(again, token)).toBe(401)
    await setUserBanned(again, { email: 'ana@example.com', banned: false })
    const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
    await sql`update personal_access_token set expires_at = now() - interval '1 minute'`
    await sql.end()
    expect(await sessionOf(again, token)).toBe(401)
  })

  it('turns a module on again without asking while its kept tables are empty', async () => {
    const databaseUrl = await createDatabase()
    const where = await project()
    await migration(where, authOf(databaseUrl, true))
    await migrate(databaseUrl, where)
    await migration(where, authOf(databaseUrl, false), { off: 'keep' })
    await migrate(databaseUrl, where)
    const again = authOf(databaseUrl, true)
    const confirmRevival = vi.fn(async () => false)
    expect((await migration(where, again, { database: { url: databaseUrl, parts: [], contractions: (sections) => trialContractions(databaseUrl, sections), readModule: async () => undefined }, confirmRevival })).snapshot).toBeDefined()
    expect(confirmRevival).not.toHaveBeenCalled()
    expect(await migrate(databaseUrl, where)).toEqual([])
    await expect(checkMigrationRecord(plainStoreDb(again), runtimeModel(again, {}), '1.0.0')).resolves.toBeUndefined()
  })

  it('turns MCP on again without --force when only the server registered its resource', async () => {
    const databaseUrl = await createDatabase()
    const where = await project()
    const target = (mcp?: true) => ({ names: settingsStoreNames({ mcp }), organizationsOn: false, organizations: undefined })
    await migrationFor(where, target(true))
    await migrate(databaseUrl, where)

    const pool = new pg.Pool({ connectionString: databaseUrl, max: 2 })
    pools.push(pool)
    await pool.query(limitsSchemaSql())
    const database = { dialect: new PostgresDialect({ pool }), type: 'postgres' as const, schemaName: 'auth' }
    const serve = async (baseURL: string, path: string) => {
      const auth = await buildAuth({ database, baseURL, secret, mailer: false, operator: false, signInProviders: [], mcp: { path } })
      const response = await auth.handler(new Request(`${baseURL}/.well-known/oauth-protected-resource`))
      expect(await response.json()).toMatchObject({ resource: baseURL + path })
      return auth
    }
    await serve(origin, '/api/mcp')
    expect(await count(databaseUrl, 'auth.oauth_resource')).toBe(1)
    await migrationFor(where, target(), { off: 'keep' })
    await migrate(databaseUrl, where)

    const confirmRevival = vi.fn(async () => false)
    const live: MigrationRun['database'] = { url: databaseUrl, parts: [], contractions: (sections) => trialContractions(databaseUrl, sections), readModule: async () => undefined }
    await migrationFor(where, target(true), { database: live, confirmRevival })
    expect(confirmRevival).not.toHaveBeenCalled()

    // A client registered after recording still stops the migration.
    await pool.query(`insert into auth.oauth_client (id, client_id, redirect_uris) values ('one', 'one', '[]')`)
    await expect(migrate(databaseUrl, where)).rejects.toThrow('its tables still hold rows: oauth_client 1.')
    await pool.query(`delete from auth.oauth_client where id = 'one'`)
    expect(await migrate(databaseUrl, where)).toEqual([])
    await serve(origin, '/api/mcp')
    expect(await count(databaseUrl, 'auth.oauth_resource')).toBe(1)
    const again = await serve('https://app.example.org', '/tools')
    const stale = await again.handler(new Request(`https://app.example.org/api/auth/oauth2/authorize?resource=${origin}/api/mcp`))
    expect(stale.headers.get('location')).toContain('error=invalid_target')
    await expect(checkMigrationRecord(plainStoreDb(again), runtimeModel(again, {}), '1.0.0')).resolves.toBeUndefined()
    expect((await pool.query('select identifier from auth.oauth_resource order by identifier')).rows).toEqual([{ identifier: `${origin}/api/mcp` }, { identifier: 'https://app.example.org/tools' }])
  })

  it('records nothing more for organizations kept off, from the default organization the config keeps', async () => {
    const databaseUrl = await createDatabase()
    const where = await project()
    const organizations = organizationsInput({ default: { id: 'main', name: 'Main', slug: 'main' } })!
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 2 })
    pools.push(pool)
    const on = createAuth({ database: pool, baseURL: origin, secret, mailer: false, operator: false, signInProviders: [], organizations })
    await migrationFor(where, { names: storeNames(on), organizationsOn: true, organizations })
    await migrate(databaseUrl, where)
    const off = authOf(databaseUrl, false)
    await migrationFor(where, { names: storeNames(off), organizationsOn: false, organizations }, { off: 'keep' })
    await migrate(databaseUrl, where)

    // The sign-in has no organizations while they are off; the config still gives their default.
    await expect(migrationFor(where, { names: storeNames(off), organizationsOn: false, organizations: undefined })).rejects.toThrow('organizations.default is not set, and organizations were on')
    expect((await migrationFor(where, { names: storeNames(off), organizationsOn: false, organizations })).snapshot).toBeUndefined()
  })
})
