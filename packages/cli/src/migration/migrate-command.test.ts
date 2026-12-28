import { chmod, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { runCommand } from '../runner'
import { protobaseVersion } from '../version/version'

const dirs: string[] = []
afterEach(() => Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))))

// A project of each kind: config only, bundled (the packages in devDependencies) and locked (in dependencies).
const packageFiles = {
  'config-only': undefined,
  bundled: { devDependencies: { '@protobase/cli': `^${protobaseVersion}` } },
  locked: { dependencies: { '@protobase/server': `^${protobaseVersion}` } },
}

const project = async (kind: keyof typeof packageFiles, migrations?: Record<string, string>) => {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), 'protobase-migrate-')))
  dirs.push(dir)
  await writeFile(path.join(dir, 'protobase.config.ts'), "export default { url: 'http://localhost:1' }\n")
  const manifest = packageFiles[kind]
  if (manifest) await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', ...manifest }))
  if (!migrations) return dir
  await mkdir(path.join(dir, 'db/migrations'), { recursive: true })
  for (const [name, sql] of Object.entries(migrations)) await writeFile(path.join(dir, 'db/migrations', name), sql)
  return dir
}

describe('protobase migrate', { timeout: 60_000 }, () => {
  it.each(Object.keys(packageFiles) as (keyof typeof packageFiles)[])('runs in a %s project, and without db/migrations applies nothing and says so', async (kind) => {
    const result = await runCommand(['migrate'], { cwd: await project(kind), env: {} })
    expect(result).toEqual({ exitCode: 0, stdout: 'the project has no db/migrations or protobase.snapshot.json\n', stderr: '' })
  })

  it('asks for a connection when there are migrations and none is given', async () => {
    const cwd = await project('config-only', { '001_one.sql': 'create table one (id int)' })
    expect(await runCommand(['migrate'], { cwd, env: {} })).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'error: Pass a connection string or --env <VARIABLE>, or set DATABASE_URL in .env\n',
    })
    expect(await runCommand(['migrate', '--env', 'APP_DATABASE_URL'], { cwd, env: {} })).toMatchObject({ exitCode: 1, stderr: 'error: Environment variable APP_DATABASE_URL is not set\n' })
  })

  it('merges the config of each --extend folder before the project\'s, as `migration --extend` does', async () => {
    const cwd = await project('config-only', { '001_one.sql': 'create table one (id int)' })
    await mkdir(path.join(cwd, 'shared'))
    await writeFile(path.join(cwd, 'shared/protobase.config.ts'), "throw new Error('the shared config loaded')\n")
    const result = await runCommand(['migrate', '--extend', 'shared'], { cwd, env: {} })
    expect(result).toMatchObject({ exitCode: 1, stderr: expect.stringContaining('the shared config loaded') })
  })

  it('leaves `migration` the command that writes migrations', async () => {
    const result = await runCommand(['migration', '--help'])
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("Rewrite protobase.snapshot.json to the framework's schema")
    for (const command of ['check', 'contract', 'up']) expect(result.stdout).toContain(command)
    expect(result.stdout).toContain('--custom <name>')
  })

  it('writes a plain custom migration to an external directory from a read-only checkout', async () => {
    const cwd = await project('config-only')
    const output = await mkdtemp(path.join(tmpdir(), 'protobase-custom-migration-'))
    dirs.push(output)
    await writeFile(path.join(cwd, 'protobase.config.ts'), 'export default { auth: false }\n')
    if (process.platform !== 'win32') await chmod(cwd, 0o555)
    try {
      expect(await runCommand(['migration', '--custom', 'draft', '--dir', output], { cwd, env: {} })).toEqual({
        exitCode: 0, stdout: `wrote ${path.relative(cwd, path.join(output, '001_draft.sql'))}: write its statements\n`, stderr: '',
      })
      expect(await readdir(output)).toEqual(['001_draft.sql'])
      expect(await readdir(cwd)).toEqual(['protobase.config.ts'])
    } finally {
      if (process.platform !== 'win32') await chmod(cwd, 0o755)
    }
  })

  it('rereads a locked app config edited between migration preflight and generation', async () => {
    const cwd = await project('locked')
    const server = path.join(cwd, 'node_modules/@protobase/server')
    await mkdir(server, { recursive: true })
    await writeFile(path.join(server, 'package.json'), JSON.stringify({ version: protobaseVersion }))
    const config = path.join(cwd, 'protobase.config.ts')
    await writeFile(config, `import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(config)}, "throw new Error('the edited config loaded')\\n")
export default { auth: false }
`)
    expect(await runCommand(['migration', '--custom', 'draft', '--record-config'], { cwd, env: {} })).toMatchObject({
      exitCode: 1, stderr: expect.stringContaining('the edited config loaded'),
    })
    expect((await readdir(cwd)).sort()).toEqual(['.protobase', 'node_modules', 'package.json', 'protobase.config.ts'])
  })
})
