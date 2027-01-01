import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connectServer, serverReachable, serverUrl } from '../../../scripts/test-db/templates'
import { presets } from '../src/presets'
import { writePreset } from '../src/write-preset'

// Each preset as an app gets it: written out at this repository's version (resolved from a local registry of packed
// tarballs when PROTOBASE_PACKED_PACKAGES is set, or from npm otherwise), in a folder outside this repository below one
// that holds sharp, as the protobase-dev image's /node_modules does, on a database of its own whose role is what the
// platform provisions: no superuser, CREATE on its own database only.
const { version: repositoryVersion } = JSON.parse(readFileSync(path.join(import.meta.dirname, '..', '..', '..', 'package.json'), 'utf8'))

type Packed = { name: string; version: string; tarball: string }

const startPackedRegistry = async (dir: string) => {
  const archives = path.resolve(dir)
  const packed: Packed[] = JSON.parse(readFileSync(path.join(archives, 'packages.json'), 'utf8'))
  const manifests = new Map<string, { manifest: Record<string, unknown>; file: string; tarball: string; integrity: string }>()
  for (const item of packed) {
    const file = path.join(archives, item.tarball)
    const manifest = JSON.parse(execFileSync('tar', ['-xzf', file, '-O', 'package/package.json'], { encoding: 'utf8' })) as Record<string, unknown>
    const integrity = `sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}`
    manifests.set(item.name, { manifest, file, tarball: item.tarball, integrity })
  }
  const server: Server = createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname)
    if (pathname.startsWith('/tarballs/')) {
      const tarball = pathname.slice('/tarballs/'.length)
      const entry = [...manifests.values()].find((item) => item.tarball === tarball)
      if (!entry) {
        res.writeHead(404).end()
        return
      }
      res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(readFileSync(entry.file))
      return
    }
    const name = pathname.slice(1)
    const entry = manifests.get(name)
    if (!entry) {
      res.writeHead(404).end()
      return
    }
    const { port } = server.address() as AddressInfo
    const version = String(entry.manifest.version)
    const tarballUrl = `http://127.0.0.1:${port}/tarballs/${encodeURIComponent(entry.tarball)}`
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        name,
        'dist-tags': { latest: version },
        versions: { [version]: { ...entry.manifest, dist: { tarball: tarballUrl, integrity: entry.integrity } } },
      }),
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    version: packed[0]!.version,
    url: `http://127.0.0.1:${port}/`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

// The provisioner's statements (protobase-cloud src/databases/provisioner.ts), for one database and its role.
const provision = async (name: string, password: string) => {
  const admin = connectServer()
  await admin.unsafe(`create role ${name} with login nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls password '${password}'`)
  await admin.unsafe(`create database ${name} template template0`)
  await admin.unsafe(`revoke all on database ${name} from public`)
  await admin.unsafe(`grant connect, temporary, create on database ${name} to ${name}`)
  await admin.end()
  const url = new URL(serverUrl)
  url.pathname = `/${name}`
  const inDatabase = postgres(url.toString(), { max: 1, onnotice: () => {} })
  await inDatabase.unsafe('revoke all on schema public from public')
  await inDatabase.unsafe(`grant usage, create on schema public to ${name}`)
  await inDatabase.end()
  url.username = name
  url.password = password
  return url.toString()
}

const drop = async (name: string) => {
  const admin = connectServer()
  await admin.unsafe(`drop database if exists ${name} with (force)`)
  await admin.unsafe(`drop role if exists ${name}`)
  await admin.end()
}

// The presets that start without resources or data: scratch and automations.
const startsEmpty = (name: string) => name === 'scratch' || name === 'automations'

const reachable = await serverReachable()
if (!reachable && process.env.CI) throw new Error('No Postgres at TEST_POSTGRES_URL: CI must run the presets tests against a Postgres service')

describe.skipIf(!reachable)('presets', () => {
  const packedDir = process.env.PROTOBASE_PACKED_PACKAGES
  let registry: Awaited<ReturnType<typeof startPackedRegistry>> | undefined
  let cacheDir: string | undefined

  beforeAll(async () => {
    if (!packedDir) return
    registry = await startPackedRegistry(packedDir)
    // A fresh cache keeps Bun from reusing an earlier npm tarball of the same repository version.
    cacheDir = mkdtempSync(path.join(tmpdir(), 'protobase-preset-cache-'))
  })

  afterAll(async () => {
    await registry?.close()
    if (cacheDir) rmSync(cacheDir, { recursive: true, force: true })
  })

  describe.each(presets)('the $name preset', (preset) => {
    const parent = mkdtempSync(path.join(tmpdir(), `protobase-preset-${preset.name}-`))
    const dir = path.join(parent, 'app')
    const database = `preset_${preset.name.replace('-', '_')}_${randomBytes(4).toString('hex')}`
    let env: NodeJS.ProcessEnv = {}
    const run = (command: string, ...args: string[]) => {
      const result = spawnSync(command, args, { cwd: dir, env, encoding: 'utf8' })
      expect(result.status, `${command} ${args.join(' ')}\n${result.stdout}${result.stderr}`).toBe(0)
    }

    beforeAll(async () => {
      const lockEnv = cacheDir ? { ...process.env, BUN_INSTALL_CACHE_DIR: cacheDir } : undefined
      writePreset(preset, registry?.version ?? repositoryVersion, dir, registry ? { registry: registry.url, env: lockEnv } : undefined)
      mkdirSync(path.join(parent, 'node_modules'))
      symlinkSync(realpathSync(path.join(import.meta.dirname, '../../../node_modules/sharp')), path.join(parent, 'node_modules/sharp'))
      const url = await provision(database, randomBytes(16).toString('hex'))
      // Only what a job passes: nothing of this repository's environment.
      env = {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        TMPDIR: process.env.TMPDIR,
        ...(cacheDir && { BUN_INSTALL_CACHE_DIR: cacheDir }),
        DATABASE_URL: url,
        PROTOBASE_SECRET: randomBytes(32).toString('base64'),
      }
    })

    afterAll(async () => {
      await drop(database)
      rmSync(parent, { recursive: true, force: true })
    })

    it('installs from its bun.lock unchanged', () => {
      run('bun', 'install', '--frozen-lockfile')
    })

    it('migrates its tables and the auth tables as the tenant role, in one go', async () => {
      run('bun', 'run', 'db:migrate')
      const sql = postgres(env.DATABASE_URL!, { max: 1 })
      const [auth] = await sql`select count(*)::int as tables from information_schema.tables where table_schema = 'auth'`
      await sql.end()
      expect(auth!.tables).toBeGreaterThan(0)
    })

    it.skipIf(startsEmpty(preset.name))('seeds its base data, with organization 1 named after the app', async () => {
      run('bun', 'run', 'db:seed:base', '--name', 'Acme Holding')
      const sql = postgres(env.DATABASE_URL!, { max: 1 })
      const [organization] = await sql`select id, name from core.organizations`
      await sql.end()
      expect(organization).toEqual({ id: 1, name: 'Acme Holding' })
    })

    // What an app that opts into sample data gets at creation: foreign keys checked, its own triggers switched off and on.
    it.skipIf(startsEmpty(preset.name))('loads its sample data as the tenant role', async () => {
      run('bun', 'run', 'db:seed', '--scale', 'small')
      const sql = postgres(env.DATABASE_URL!, { max: 1 })
      const [organizations] = await sql`select count(*)::int as count from core.organizations`
      const [triggers] = await sql`select count(*)::int as disabled from pg_trigger where not tgisinternal and tgenabled = 'D'`
      await sql.end()
      expect({ ...organizations, ...triggers }).toEqual({ count: 2, disabled: 0 })
    })

    it('typechecks and passes its own unit tests', () => {
      run('bun', 'run', 'typecheck')
      run('bun', 'run', 'test')
    })

    // A preset without resources yet is refused by doctor.
    it.skipIf(startsEmpty(preset.name))('matches its database according to protobase doctor', () => {
      const result = spawnSync('bun', ['run', 'protobase', 'doctor', '--env', 'DATABASE_URL'], { cwd: dir, env, encoding: 'utf8' })
      expect(result.stdout, result.stderr).toContain('Checked ')
      const errors = result.stdout.split('\n').filter((line) => line.startsWith('  error')).map((line) => line.replace(/^ +error +/, ''))
      expect(errors).toEqual([])
    })

    it('builds its deploy bundle', () => {
      run('bun', 'run', 'build')
      expect(existsSync(path.join(dir, 'dist', 'protobase.bundle.json'))).toBe(true)
    })
  })
})
