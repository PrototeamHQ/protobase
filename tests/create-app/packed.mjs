// Runs after --pack, before the release exists on the registry. Serve the actual tarballs on the package
// scope alone so a frozen install checks every integrity hash in the shipped lock.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { databaseUrl, installPostgres, startPostgres, stopPostgres } from '@protobase/cli/postgres'
import postgres from 'postgres'
import { generateApp } from '../../packages/create-protobase/src/generate'
import { checkModuleErrors } from './module-errors.mjs'
import { addPasskeyAndSignIn } from './passkey.mjs'
import { checkLibraries } from './check-libraries.mjs'
import { checkLayoutBuild } from './layout-build.mjs'
import { checkTypesOnly } from './types-only.mjs'
import { checkTypesSetup } from './types-setup.mjs'
import { postgresInstallDir } from '../../packages/cli/src/db/project-postgres'
import { freePort } from '../../packages/cli/tests/support/database'
import { serveOnFreePort, stopProcess } from '../../packages/cli/tests/support/serve-process'

const archives = path.resolve(process.argv[2])
const packed = JSON.parse(readFileSync(path.join(archives, 'packages.json'), 'utf8'))
const root = mkdtempSync(path.join(tmpdir(), 'protobase-packed-'))
const fixture = await Bun.file(path.join(import.meta.dirname, 'fixture/package.json')).json()
const archive = 'fixture-modules-1.0.0.tgz'
const types = packed.find(({ name }) => name === '@protobase/types')
// The modules, and what draws the PDF one of them makes, with the packages that needs.
const modules = packed.filter(({ name }) => ['@protobase/modules', '@protobase/documents', '@protobase/layout', '@protobase/schema'].includes(name))
const packument = (manifest, file, url) => {
  const integrity = `sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}`
  return Response.json({
    name: manifest.name, 'dist-tags': { latest: manifest.version },
    versions: { [manifest.version]: { ...manifest, dist: { tarball: url, integrity } } },
  })
}
const registry = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch(request) {
    const pathname = decodeURIComponent(new URL(request.url).pathname)
    const tarball = path.join(root, archive)
    if (pathname === `/${fixture.name}`) return packument(fixture, tarball, new URL(archive, registry.url).href)
    // The one package an app adds after its lock was made; it has no dependencies.
    if (pathname === `/${types.name}`) {
      const { name, version, tarball: file } = types
      return packument({ name, version }, path.join(archives, file), new URL(`${name}/-/${file.replace('protobase-', '')}`, registry.url).href)
    }
    if (pathname === `/${archive}`) return new Response(Bun.file(tarball))
    const file = `protobase-${path.basename(pathname)}`
    return packed.some(({ tarball }) => tarball === file) ? new Response(Bun.file(path.join(archives, file))) : new Response(null, { status: 404 })
  },
})
const env = { PATH: process.env.PATH, HOME: process.env.HOME, BUN_INSTALL_CACHE_DIR: path.join(root, 'cache') }
const run = async (cwd, ...cmd) => {
  const child = Bun.spawn(cmd, { cwd, env, stdout: 'inherit', stderr: 'inherit' })
  assert.equal(await child.exited, 0, cmd.join(' '))
}

const createUser = async (cwd, { email, password }) => {
  const child = Bun.spawn(['bun', 'run', 'protobase', 'users', 'create', email, '--password-stdin'], { cwd, env, stdin: new Blob([password]), stdout: 'inherit', stderr: 'inherit' })
  assert.equal(await child.exited, 0, 'users create')
}

const useRegistry = (cwd) => writeFileSync(path.join(cwd, '.npmrc'), `@protobase:registry=${registry.url}\n@fixture:registry=${registry.url}\n`)

const install = async (cwd) => {
  useRegistry(cwd)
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
    if (withModules) assert.equal(readFileSync(path.join(cwd, 'node_modules', fixture.name, 'installed'), 'utf8'), 'ok')
    await run(cwd, 'bun', 'run', 'typecheck')
    await run(cwd, 'bun', 'run', 'db:migrate')
    await run(cwd, 'bun', 'run', 'doctor')
    const sql = postgres(env.DATABASE_URL, { max: 1 })
    try {
      const rows = await sql`select id from migrations.history order by applied_at`
      const snapshot = JSON.parse(readFileSync(path.join(cwd, 'protobase.snapshot.json')))
      assert.deepEqual(rows.map(({ id }) => id).sort(), [snapshot.endsAt.id, ...(withModules ? ['app-module:%40fixture%2Fmodules%2Fentries/001_create.sql'] : [])].sort())
      if (withModules) assert.deepEqual(snapshot.decisions.appModules, {
        '@fixture/modules/entries': { version: '1.0.0', settings: { visible: true } },
        '@fixture/modules/extra': { version: '1.0.0', settings: {} },
      })
      assert.equal(snapshot.decisions.organizations.everOn, false)
      assert.ok(snapshot.model.auth.modules.mcp)
      assert.ok(snapshot.model.auth.modules.platform_devices)
    } finally {
      await sql.end()
    }
    await run(cwd, 'bun', 'run', 'build')
    const loadedFiles = path.join(cwd, 'loaded-files.txt')
    const person = { email: 'root@example.com', password: randomBytes(16).toString('hex') }
    if (withModules) await createUser(cwd, person)
    const served = await serveOnFreePort((port) => spawn('bun', ['--preload', path.join(import.meta.dirname, 'loaded-files.mjs'), 'node_modules/@protobase/cli/bin/protobase.mjs', 'serve', 'dist'], {
      cwd, env: { ...env, PORT: String(port), PROTOBASE_URL: `http://localhost:${port}`, LOADED_FILES: loadedFiles },
    }), 60_000)
    try {
      assert.equal((await fetch(`${served.base}/api/auth/jwks`)).status, 200)
      if (withModules) assert.match((await fetch(`${served.base}/api/mcp`, { method: 'POST' })).headers.get('www-authenticate'), /resource_metadata=/)
      if (withModules) await addPasskeyAndSignIn(served.base, person)
    } finally {
      await stopProcess(served.child, 'SIGTERM')
    }
    const loaded = readFileSync(loadedFiles, 'utf8').split('\n')
    assert.ok(loaded.some((file) => file.endsWith('/@protobase/cli/dist/serve/serve-dir.js')))
    assert.deepEqual(loaded.filter((file) => /\/node_modules\/(?:vite|rolldown|@rolldown|lightningcss|ts-morph|@tailwindcss|@vitejs|@sentry)\//.test(file)), [], 'serve loads no build tool')
    assert.equal(loaded.some((file) => file.includes('/node_modules/@modelcontextprotocol/server/')), withModules, 'serve loads the MCP SDK with the first MCP request')
    assert.ok(!loaded.some((file) => file.includes('/node_modules/@react-email/render/')), 'serve loads no email renderer')
    // The bundle carries Better Auth's passkey plugin, with the library it checks passkeys with loaded on first use.
    assert.equal(loaded.some((file) => file.includes('/node_modules/@simplewebauthn/server/')), withModules, 'serve loads the passkey library with the first passkey')
    assert.deepEqual(loaded.filter((file) => /\/node_modules\/(?:file-type|strtok3)\//.test(file)), [], 'serve loads no file type detection')
  } finally {
    stopPostgres(pg)
  }
}

try {
  let stalled
  await assert.rejects(serveOnFreePort(() => {
    stalled = spawn('bun', ['-e', 'setInterval(() => {}, 1000)'])
    return stalled
  }, 50), /did not listen in time/)
  assert.equal(stalled.signalCode, 'SIGKILL')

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
  const source = await generateApp({ name: 'blank', modules: [] })
  assert.equal(source.get('bun.lock'), readFileSync(path.join(blank, 'bun.lock'), 'utf8'))
  assert.equal(source.get('protobase.config.ts'), config(blank))
  await check(blank, false)
  // The blank starter has neither layout JSX nor frames, and gets the prebuilt shell. Its build needs no TypeScript
  // parser and none of the tools that build a shell or a frame.
  await run(blank, 'bun', '-e', `
    import assert from 'node:assert/strict'
    import { runCommand } from '@protobase/cli/runner'
    const result = await runCommand(['build'])
    assert.equal(result.exitCode, 0, result.stderr + result.stdout)
    assert.deepEqual(Object.keys(require.cache).filter(file => /\\/node_modules\\/(?:ts-morph|@ts-morph|@tailwindcss|@vitejs|@sentry)\\//.test(file)), [])
  `)
  // Neither does one with both: a page of layout JSX that draws a frame.
  await checkLayoutBuild(blank, run)
  const erp = path.join(root, 'erp')
  await run(host, 'node', 'node_modules/create-protobase/bin/create-protobase.mjs', erp, '--preset', 'erp')
  await checkTypesOnly({ app: erp, tarball: path.join(archives, types.tarball), modules: Object.fromEntries(modules.map(({ name, tarball }) => [name, `file:${path.join(archives, tarball)}`])), tools: blank, run })
  const starter = path.join(root, 'starter')
  await generateApp({ name: 'starter', modules: [], targetDir: starter })
  useRegistry(starter)
  await checkTypesSetup({ app: starter, tools: blank, version: types.version, run })
  await run(path.join(import.meta.dirname, 'fixture'), 'bun', 'pm', 'pack', '--destination', root)
  const file = path.join(blank, 'package.json')
  const app = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ ...app, trustedDependencies: [fixture.name] }))
  await run(blank, 'bun', 'add', `${fixture.name}@${fixture.version}`)
  const before = config(blank)
  await checkModuleErrors(blank, env)
  assert.equal(config(blank), before)
  const generate = `
    import assert from 'node:assert/strict'
    import { generateApp } from 'create-protobase'
    const options = {
      name: 'blank', packagesDir: '../blank',
      modules: [
        { target: '@fixture/modules/entries', options: { table: 'entries' } },
        { target: '@fixture/modules/extra', options: { enabled: false } },
      ],
    }
    const files = await generateApp(options)
    assert.deepEqual(JSON.parse(files.get('package.json')).trustedDependencies, ['@fixture/modules'])
    assert.deepEqual(await generateApp({ ...options, targetDir: '../selected' }), files)
    await assert.rejects(generateApp({ ...options, modules: [{ target: '@fixture/modules/absent' }], targetDir: '../refused' }), /No module/)
  `
  await run(host, 'node', '--input-type=module', '-e', generate)
  assert.ok(!existsSync(path.join(root, 'refused')))
  await run(blank, 'bun', 'run', 'protobase', 'module', 'add', '@fixture/modules/entries', '--options', '{"table":"entries"}')
  await run(blank, 'bun', 'run', 'protobase', 'module', 'add', '@fixture/modules/extra', '--options', '{"enabled":false}')
  assert.equal(config(selected), config(blank))
  assert.ok(!config(selected).includes("resources: 'none'"))
  env.BUN_INSTALL_CACHE_DIR = path.join(root, 'selected-cache')
  await check(selected, true)
  await checkLibraries(selected, run)
} finally {
  registry.stop(true)
  rmSync(root, { recursive: true, force: true })
}
