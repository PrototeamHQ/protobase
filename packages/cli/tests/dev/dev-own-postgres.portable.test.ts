import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import postgres from 'postgres'
import { afterAll, describe, expect, it } from 'vitest'
import { appDatabase, postgresInstallDir, projectPostgresDir } from '../../src/db/project-postgres'
import { isPostgresRunning, runningPort, stopPostgres } from '../../src/postgres'
import { bin, root } from '../support/auth-project'

// `protobase dev` without a DATABASE_URL, on the project's own PostgreSQL in .protobase/postgres: the real binaries,
// downloaded into the user's cache folder on first use. PostgreSQL refuses to run as root, so CI runs this on the
// runner's own user (project `portable-postgres`, `bun run test:portable-postgres`), not in the integration image.

const scratch = path.join(root, 'tests/apps/scratch')
const hasApp = ['index.html', 'main.tsx'].every((file) => existsSync(path.join(root, 'packages/ui/src/app', file)))

// A copy of the scratch example inside it, so it resolves the same packages; the repository ignores .build-test-*.
const projectDir = mkdtempSync(path.join(scratch, '.build-test-own-postgres-'))
for (const file of ['package.json', 'protobase.config.ts', 'protobase.snapshot.json', 'config', 'db']) cpSync(path.join(scratch, file), path.join(projectDir, file), { recursive: true })
// An .env of its own, empty, so that the commands look no further up for one, such as the repository's.
writeFileSync(path.join(projectDir, '.env'), '')
const dir = projectPostgresDir(projectDir)
const data = path.join(dir, 'data')

// The environment without any database URL, so every command falls back to the project's own PostgreSQL.
const { DATABASE_URL: _url, TEST_POSTGRES_URL: _test, ...inherited } = process.env
const env = { ...inherited, PROTOBASE_SECRET: 'portable-postgres-test-secret-portable-postgres' } as Record<string, string>

// A command with exactly that environment, as dev gets it.
const command = (args: string[]) =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, [bin, ...args], { cwd: projectDir, env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })

const until = async (check: () => boolean) => {
  for (const deadline = Date.now() + 60_000; !check(); ) {
    if (Date.now() > deadline) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

const startDev = () => {
  const child = spawn(process.execPath, [bin, 'dev'], { cwd: projectDir, env })
  const output = new Promise<string>((resolve, reject) => {
    let text = ''
    const collect = (chunk: Buffer) => {
      text += chunk
      if (text.includes('protobase dev ready')) resolve(text)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.once('exit', (code) => reject(new Error(`protobase dev exited with ${code}:\n${text}`)))
  })
  return { child, output }
}

const stopDev = async (child: ChildProcess) => {
  if (child.exitCode !== null) return
  const exited = new Promise((resolve) => child.once('exit', resolve))
  child.kill('SIGINT')
  await exited
}

const server = { bin: path.join(postgresInstallDir(), 'bin'), data }

const show = async (setting: string) => {
  const password = readFileSync(path.join(dir, 'password'), 'utf8').trim()
  const sql = postgres(`postgres://protobase:${password}@127.0.0.1:${runningPort(data)}/${appDatabase}`, { max: 1 })
  const [row] = await sql.unsafe(`show ${setting}`)
  await sql.end()
  return Object.values(row!)[0]
}

describe.skipIf(!hasApp || process.getuid?.() === 0)("protobase dev on the project's own PostgreSQL", () => {
  afterAll(() => {
    stopPostgres(server)
    rmSync(projectDir, { recursive: true, force: true })
  })

  it('creates the database with dev, migrates, serves, keeps the data across restarts and stops with dev', { timeout: 600_000 }, async () => {
    // Without the migrations, dev stops at its check of the database, and the server it started stops with it.
    const unmigrated = startDev()
    await expect(unmigrated.output).rejects.toThrow('protobase dev exited')
    expect(existsSync(path.join(data, 'PG_VERSION'))).toBe(true)
    expect(isPostgresRunning(server)).toBe(false)

    // The folder dev made is what the other commands use, each starting the server and stopping it after.
    const migrated = await command(['migrate'])
    expect(migrated.stderr).toBe('')
    expect(migrated.status).toBe(0)
    expect(isPostgresRunning(server)).toBe(false)

    const first = startDev()
    const banner = await first.output
    expect(banner).toContain(`database .protobase${path.sep}postgres (PostgreSQL 18`)
    expect(banner).toContain('stopped with dev')
    expect(await show('wal_level')).toBe('logical')
    // A command beside a running dev uses its server and leaves it running.
    const created = await command(['users', 'create', 'owner@example.com', '--generate-password'])
    expect(created.stdout).toContain('Created admin owner@example.com')
    expect(isPostgresRunning(server)).toBe(true)
    await stopDev(first.child)
    expect(isPostgresRunning(server)).toBe(false)

    // The data outlives the server: the next dev reads the user written before.
    const second = startDev()
    expect(await second.output).toContain('sign in as one of its users')
    await stopDev(second.child)
    const listed = await command(['users', 'list'])
    expect(listed.stdout).toContain('owner@example.com')
    expect(isPostgresRunning(server)).toBe(false)
  })

  it('shares the server a script started with dev, and stops it once both end', { timeout: 600_000 }, async () => {
    writeFileSync(path.join(projectDir, 'hold.ts'), "import { existsSync } from 'node:fs'\nwhile (!existsSync('release')) await new Promise((resolve) => setTimeout(resolve, 100))\n")
    const held = command(['run', 'hold.ts'])
    await until(() => isPostgresRunning(server))
    const dev = startDev()
    expect(await dev.output).toContain('stopped once dev and the command that started it end')
    writeFileSync(path.join(projectDir, 'release'), '')
    expect((await held).status).toBe(0)
    expect(isPostgresRunning(server)).toBe(true)
    expect(await show('wal_level')).toBe('logical')
    await stopDev(dev.child)
    expect(isPostgresRunning(server)).toBe(false)
  })
})
