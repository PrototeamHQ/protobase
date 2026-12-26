import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { accessRevocation } from '@protobase/server'
import postgres from 'postgres'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { manifestFile } from '../../src/bundle/manifest'
import { protobaseVersion } from '../../src/version/version'
import { root, runFile } from '../support/auth-project'
import { databaseReachable, testDatabaseUrl } from '../support/database'
import { serveOnFreePort, stopProcess, withDatabase } from '../support/serve-process'
import { serveRuntime } from '../support/serve-runtime'

// afterAll drops every database the tests made, one at a time, and a loaded Postgres takes seconds for some drops.
vi.setConfig({ hookTimeout: 30_000, testTimeout: 60_000 })

const url = testDatabaseUrl()
const reachable = await databaseReachable(url)

const maintenance = () => postgres(withDatabase(url, 'postgres'), { max: 1, onnotice: () => {} })

// `migrate` connects as an app does: a role that owns its database and is no superuser.
const role = `protobase_migrate_${randomBytes(4).toString('hex')}`
const password = `pw${randomBytes(12).toString('hex')}`

const databases: string[] = []
const createDatabase = async () => {
  const name = `protobase_migrate_command_${randomBytes(4).toString('hex')}`
  const sql = maintenance()
  await sql.unsafe(`create database ${name} owner ${role}`)
  await sql.end()
  databases.push(name)
  const next = new URL(withDatabase(url, name))
  next.username = role
  next.password = password
  return next.toString()
}

// A bundle as `protobase build` lays it out, whose config turns on nothing of the framework's schema, which `migrate`
// loads for the names of the framework's steps.
const folders: string[] = []
const createBundle = async (
  migrations: Record<string, string> | undefined,
  versions = { protobase: protobaseVersion, shell: protobaseVersion },
  access?: string,
  config: Record<string, unknown> = { url: 'http://localhost:1', auth: false },
) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-migrate-bundle-'))
  folders.push(dir)
  const shell = { protobase: versions.shell, paths: ['/index.html'] }
  const manifest = { version: 3, protobase: versions.protobase, server: 'protobase.config.js', public: 'public', spa: 'index.html', api: ['/api'], theme: 'protobase.theme.css', shell }
  await writeFile(path.join(dir, manifestFile), JSON.stringify({ ...manifest, ...(migrations && { migrations: 'migrations' }), ...(access && { access }) }))
  await writeFile(path.join(dir, 'protobase.config.js'), `export const own = { config: ${JSON.stringify(config)}, label: 'protobase.config.ts', files: { functions: {}, modules: {} } }\nexport const extensions = []\nexport const packages = {}\n`)
  if (!migrations) return dir
  await mkdir(path.join(dir, 'migrations'))
  for (const [name, sql] of Object.entries(migrations)) await writeFile(path.join(dir, 'migrations', name), sql)
  return dir
}

// The runtime's command line, the image's executable in CI (support/serve-runtime.ts), with only the environment given.
const migrate = (bundle: string, env: Record<string, string>) => {
  const { file, args } = serveRuntime(['migrate', bundle])
  return runFile(file, args, root, { DATABASE_URL: '', ...env })
}

const tables = async (databaseUrl: string) => {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  const rows = await sql`select table_name from information_schema.tables where table_schema = 'public' order by table_name`
  await sql.end()
  return rows.map((row) => row.table_name)
}

afterEach(async () => {
  await Promise.all(folders.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

beforeAll(async () => {
  if (!reachable) return
  const sql = maintenance()
  await sql.unsafe(`create role ${role} with login nosuperuser nocreatedb nocreaterole password '${password}'`)
  await sql.end()
})

afterAll(async () => {
  if (!reachable) return
  const sql = maintenance()
  for (const name of databases) await sql.unsafe(`drop database if exists ${name} with (force)`)
  await sql.unsafe(`drop role if exists ${role}`)
  await sql.end()
})

describe.skipIf(!reachable)('loading the config of an existing bundle', () => {
  const priorRelease = { protobase: '0.159.2', shell: '0.159.2' }

  it('serves an existing bundle whose config is valid', async () => {
    const databaseUrl = await createDatabase()
    const bundle = await createBundle(undefined, priorRelease, undefined, {
      auth: false,
      authenticate: { jwksUrl: 'https://auth.example.invalid/keys', issuer: 'https://auth.example.invalid' },
    })
    const { file, args } = serveRuntime(['serve', path.join(bundle, 'protobase.config.js')])
    let child: ChildProcess | undefined
    try {
      const { base } = await serveOnFreePort((port) => {
        child = spawn(file, args, { cwd: root, env: {
          ...process.env, DATABASE_URL: databaseUrl, PORT: String(port), PROTOBASE_STARTUP_CHECKS: 'false', PROTOBASE_JOBS: 'false',
        } })
        return child
      }, 30_000)
      const health = await fetch(`${base}/health`)
      expect(health.status).toBe(200)
      expect(await health.json()).toEqual({ status: 'ok' })
    } finally {
      await stopProcess(child, 'SIGTERM')
    }
  })

  it('refuses invalid settings in migrate-release and serve before changing the database', async () => {
    const databaseUrl = await createDatabase()
    const bundle = await createBundle(undefined, priorRelease, 'ab'.repeat(32), { jobz: {}, apiKeys: 'maybe' })
    const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
    try {
      await sql.unsafe("create schema relay; create table relay.live_access (one boolean primary key default true check (one), id text not null, config text not null); insert into relay.live_access (id, config) values ('a1', 'before')")
      const error = 'error: Invalid config settings:\n  protobase.config.ts · jobz: Unknown option. Did you mean "jobs"?\n' +
        '  protobase.config.ts · apiKeys: Expected false or an object.\n'
      for (const command of ['migrate-release', 'serve']) {
        const { file, args } = serveRuntime([command, path.join(bundle, 'protobase.config.js')])
        expect(await runFile(file, args, root, { DATABASE_URL: databaseUrl, PORT: '0' })).toEqual({ status: 78, stdout: '', stderr: error })
      }
      expect(await tables(databaseUrl)).toEqual([])
      expect(await sql`select to_regclass('migrations.history') as history`).toEqual([{ history: null }])
      expect(await sql`select id, config from relay.live_access`).toEqual([{ id: 'a1', config: 'before' }])
    } finally {
      await sql.end()
    }
  })
})

describe.skipIf(!reachable)('protobase-serve migrate', () => {
  it("applies the bundle's migrations with DATABASE_URL alone", async () => {
    const databaseUrl = await createDatabase()
    const bundle = await createBundle({ '001_one.sql': 'create table one ();\n' })

    const applied = await migrate(bundle, { DATABASE_URL: databaseUrl })
    expect(applied.stderr).toBe('')
    expect(applied.stdout).toBe('applying 001_one.sql\napplied 1 migrations\n')
    expect(applied.status).toBe(0)
    expect(await tables(databaseUrl)).toEqual(['one'])

    const again = await migrate(bundle, { DATABASE_URL: databaseUrl })
    expect(again.stdout).toBe('the database is up to date\n')
  })

  it("takes the release from the framework the bundle was built with, not its shell's copy, and refuses another", async () => {
    const files = { '001_one.sql': 'create table one ();\n' }
    const newerShell = await migrate(await createBundle(files, { protobase: protobaseVersion, shell: '999.0.0' }), { DATABASE_URL: await createDatabase() })
    expect(newerShell.stdout).toBe('applying 001_one.sql\napplied 1 migrations\n')
    expect(newerShell.status).toBe(0)

    const databaseUrl = await createDatabase()
    const otherRelease = await migrate(await createBundle(files, { protobase: '0.0.1', shell: protobaseVersion }), { DATABASE_URL: databaseUrl })
    expect(otherRelease.stderr.split('\n')[0]).toBe(`error: The bundle was built on Protobase 0.0.1 and this runtime is ${protobaseVersion}: run its \`migrate\` on the Protobase 0.0.1 runtime, then \`migrate-release\` on this one`)
    expect(otherRelease.status).toBe(1)
    expect(await tables(databaseUrl)).toEqual([])
  })

  it('says so for a bundle without migrations, needing no database', async () => {
    const result = await migrate(await createBundle(undefined), {})
    expect(result.stdout).toBe('the bundle has no migrations\n')
    expect(result.status).toBe(0)
  })

  it("gives the live tokens a new access id for a bundle without migrations of another config", async () => {
    const databaseUrl = await createDatabase()
    const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
    await sql.unsafe("create schema relay; create table relay.live_access (one boolean primary key default true check (one), id text not null, config text not null); insert into relay.live_access (id, config) values ('a1', 'before')")
    const result = await migrate(await createBundle(undefined, undefined, 'ab'.repeat(32)), { DATABASE_URL: databaseUrl })
    expect(result.stdout).toBe('the bundle has no migrations\n')
    expect(result.status).toBe(0)
    const [row] = await sql<{ id: string; config: string }[]>`select id, config from relay.live_access`
    await sql.end()
    expect(row).toEqual({ id: expect.not.stringMatching(/^a1$/), config: 'ab'.repeat(32) })
  })

  it.each([false, true])('reports invalid settings and handles live access when SQL migrations are present: %s', async (hasMigrations) => {
    const databaseUrl = await createDatabase()
    const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
    const access = 'ab'.repeat(32)
    const migrations = hasMigrations ? { '001_one.sql': 'create table one ();\n' } : undefined
    try {
      await sql.unsafe(`
        create schema relay;
        create table relay.live_access (one boolean primary key default true check (one), id text not null, config text not null);
        insert into relay.live_access (id, config) values ('a1', 'before');
        create schema changes;
        create table changes.revocations (sid text primary key, exp bigint not null);
      `)
      const bundle = await createBundle(migrations, undefined, access, { jobz: {} })
      const result = await migrate(bundle, { DATABASE_URL: databaseUrl })

      expect(result.status).toBe(78)
      expect(result.stderr).toBe('error: Invalid config settings:\n  protobase.config.ts · jobz: Unknown option. Did you mean "jobs"?\n')
      expect(await tables(databaseUrl)).toEqual([])
      expect(await sql`select to_regclass('migrations.history') as history`).toEqual([{ history: null }])
      expect(await sql`select id, config from relay.live_access`).toEqual(hasMigrations
        ? [{ id: 'a1', config: 'before' }]
        : [{ id: expect.not.stringMatching(/^a1$/), config: access }])
      expect(await sql`select sid from changes.revocations`).toEqual(hasMigrations ? [] : [{ sid: accessRevocation('a1') }])
    } finally {
      await sql.end()
    }
  })

  it('fails without DATABASE_URL, or when the folder the manifest names is missing', async () => {
    const unset = await migrate(await createBundle({ '001_one.sql': 'create table one ();\n' }), {})
    expect(unset.status).toBe(1)
    expect(unset.stderr.split('\n')[0]).toBe('error: No database: set DATABASE_URL')

    const bundle = await createBundle({})
    await rm(path.join(bundle, 'migrations'), { recursive: true })
    const missing = await migrate(bundle, { DATABASE_URL: await createDatabase() })
    expect(missing.status).toBe(1)
    expect(missing.stdout).not.toMatch(/applied|up to date/)
  })

  it('fails closed, leaving the schema unchanged, when the connection dies mid-run', async () => {
    const databaseUrl = await createDatabase()
    const bundle = await createBundle({ '001_one.sql': 'create table one ();\n', '002_two.sql': 'create table two ();\nselect pg_terminate_backend(pg_backend_pid());\n' })

    const result = await migrate(bundle, { DATABASE_URL: databaseUrl })
    expect(result.status).not.toBe(0)
    expect(result.stdout).not.toMatch(/applied|up to date/)
    expect(await tables(databaseUrl)).toEqual([])
  })

  it('never prints the database password, on a wrong one or a server that refuses connections', async () => {
    const bundle = await createBundle({ '001_one.sql': 'create table one ();\n' })
    const wrong = new URL(await createDatabase())
    wrong.password = `wrong${randomBytes(8).toString('hex')}`
    const refused = `postgres://${role}:${password}@127.0.0.1:1/none`

    for (const [databaseUrl, secret] of [[wrong.toString(), wrong.password], [refused, password]] as const) {
      const result = await migrate(bundle, { DATABASE_URL: databaseUrl })
      expect(result.status).toBe(1)
      expect(result.stdout + result.stderr).not.toContain(secret)
      expect(result.stdout + result.stderr).not.toContain(databaseUrl)
    }
  })
})
