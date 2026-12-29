// Runs after --pack, before the release exists on the registry. Serve the actual tarballs on the package
// scope alone so a frozen install checks every integrity hash in the shipped lock.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { databaseUrl, installPostgres, startPostgres, stopPostgres } from '@protobase/cli/postgres'
import postgres from 'postgres'
import { checkModuleErrors } from './module-errors.mjs'
import { postgresInstallDir } from '../../packages/cli/src/db/project-postgres'
import { freePort } from '../../packages/cli/tests/support/database'
import { serveOnFreePort, stopProcess } from '../../packages/cli/tests/support/serve-process'

const archives = path.resolve(process.argv[2])
const packed = JSON.parse(readFileSync(path.join(archives, 'packages.json'), 'utf8'))
const root = mkdtempSync(path.join(tmpdir(), 'protobase-packed-'))
const registry = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch(request) {
    const file = `protobase-${path.basename(new URL(request.url).pathname)}`
    return packed.some(({ tarball }) => tarball === file) ? new Response(Bun.file(path.join(archives, file))) : new Response(null, { status: 404 })
  },
})
const env = { PATH: process.env.PATH, HOME: process.env.HOME, BUN_INSTALL_CACHE_DIR: path.join(root, 'cache') }
const run = async (cwd, ...cmd) => {
  const child = Bun.spawn(cmd, { cwd, env, stdout: 'inherit', stderr: 'inherit' })
  assert.equal(await child.exited, 0, cmd.join(' '))
}

const install = async (cwd) => {
  writeFileSync(path.join(cwd, '.npmrc'), `@protobase:registry=${registry.url}\n`)
  await run(cwd, 'bun', 'install', '--frozen-lockfile')
}

const check = async (cwd, withModules) => {
  const pg = {
    bin: await installPostgres(postgresInstallDir()), data: path.join(cwd, 'data'), log: path.join(cwd, 'pg.log'),
    port: await freePort(), user: 'app', password: randomBytes(16).toString('hex'),
  }
  startPostgres(pg)
  try {
    env.DATABASE_URL = databaseUrl(pg)
    env.PROTOBASE_SECRET = randomBytes(32).toString('base64')
    env.PROTOBASE_URL = 'http://localhost'
    await install(cwd)
    await run(cwd, 'bun', 'run', 'typecheck')
    await run(cwd, 'bun', 'run', 'db:migrate')
    await run(cwd, 'bun', 'run', 'doctor')
    const sql = postgres(env.DATABASE_URL, { max: 1 })
    try {
      const rows = await sql`select id from migrations.history order by applied_at`
      const snapshot = JSON.parse(readFileSync(path.join(cwd, 'protobase.snapshot.json')))
      assert.deepEqual(rows.map(({ id }) => id).sort(), [snapshot.endsAt.id, ...(withModules ? ['app-module:fixture%2Fentries/001_create.sql'] : [])].sort())
      if (withModules) assert.deepEqual(snapshot.decisions.appModules, {
        'fixture/entries': { version: '1.0.0', settings: { visible: true } },
        'fixture/extra': { version: '1.0.0', settings: {} },
      })
      assert.equal(snapshot.decisions.organizations.everOn, false)
      assert.ok(snapshot.model.auth.modules.mcp)
      assert.ok(snapshot.model.auth.modules.platform_devices)
    } finally {
      await sql.end()
    }
    await run(cwd, 'bun', 'run', 'build')
    const served = await serveOnFreePort((port) => spawn('bun', ['node_modules/@protobase/cli/bin/protobase.mjs', 'serve', 'dist'], {
      cwd, env: { ...env, PORT: String(port), PROTOBASE_URL: `http://localhost:${port}` },
    }), 60_000)
    try {
      assert.equal((await fetch(`${served.base}/api/auth/jwks`)).status, 200)
    } finally {
      await stopProcess(served.child)
    }
  } finally {
    stopPostgres(pg)
  }
}

try {
  const host = path.join(root, 'host')
  mkdirSync(host)
  const { 'create-protobase': generator, ...overrides } = Object.fromEntries(packed.map(({ name, tarball }) => [name, `file:${path.join(archives, tarball)}`]))
  writeFileSync(path.join(host, 'package.json'), JSON.stringify({ type: 'module', dependencies: { 'create-protobase': generator }, overrides }))
  await run(host, 'bun', 'install', '--ignore-scripts')
  const blank = path.join(root, 'blank')
  const selected = path.join(root, 'selected')
  await run(host, 'node', 'node_modules/create-protobase/bin/create-protobase.mjs', blank, '--preset', 'scratch')
  assert.ok(!existsSync(path.join(host, 'node_modules/create-protobase/dist/templates/scratch')))
  const config = (dir) => readFileSync(path.join(dir, 'protobase.config.ts'), 'utf8')
  assert.match(config(blank), /name: "blank"/)
  assert.match(config(blank), /resources: 'none'/)
  assert.match(config(blank), /mcpEndpoint: \{"writes":true\}/)
  await check(blank, false)
  await run(path.join(import.meta.dirname, 'fixture'), 'bun', 'pm', 'pack', '--destination', root)
  await run(blank, 'bun', 'add', `file:${path.join(root, 'fixture-1.0.0.tgz')}`)
  const before = config(blank)
  await checkModuleErrors(blank, env)
  assert.equal(config(blank), before)
  const generate = `
    import assert from 'node:assert/strict'
    import { generateApp } from 'create-protobase'
    const options = {
      name: 'blank', packagesDir: '../blank',
      modules: [
        { target: 'fixture/entries', options: { table: 'entries' } },
        { target: 'fixture/extra', options: { enabled: false } },
      ],
    }
    const files = await generateApp(options)
    assert.deepEqual(await generateApp({ ...options, targetDir: '../selected' }), files)
    await assert.rejects(generateApp({ ...options, modules: [{ target: 'fixture/absent' }], targetDir: '../refused' }), /No module/)
  `
  await run(host, 'node', '--input-type=module', '-e', generate)
  assert.ok(!existsSync(path.join(root, 'refused')))
  await run(blank, 'bun', 'run', 'protobase', 'module', 'add', 'fixture/entries', '--options', '{"table":"entries"}')
  await run(blank, 'bun', 'run', 'protobase', 'module', 'add', 'fixture/extra', '--options', '{"enabled":false}')
  assert.equal(config(selected), config(blank))
  assert.ok(!config(selected).includes("resources: 'none'"))
  await check(selected, true)
} finally {
  registry.stop(true)
  rmSync(root, { recursive: true, force: true })
}
