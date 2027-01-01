import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { importProjectFiles } from '../project/import-project-file'
import { projectJobs, projectOptions } from './project-parts'
import { configFileOf, readConfigFile } from './read-config'
import { loadSourceConfig } from './source-config'

const root = path.resolve(__dirname, '../../../..')
const configEnv = (env: Record<string, string> = {}) => ({ command: 'tool' as const, env, root: '.' })

describe('reading a config', () => {
  let dir = ''
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-config-'))
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  const importModules = (files: string[]) => importProjectFiles(files, dir)

  const write = async (files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(dir, file)), { recursive: true })
      await writeFile(path.join(dir, file), text)
    }
  }

  it('reads a TypeScript config, with the values it imports and the environment it branches on', async () => {
    await write({
      'protobase.config.ts': "import { roles } from './roles'\nexport default ({ env }: { env: Record<string, string | undefined> }) => ({ url: env.URL ?? 'http://x', auth: { roles } })\n",
      'roles.ts': "export const roles = ['admin', 'sales']\n",
    })
    expect(await readConfigFile(path.join(dir, 'protobase.config.ts'), configEnv({ URL: 'https://shop.example.com' }), importModules)).toEqual({ url: 'https://shop.example.com', auth: { roles: ['admin', 'sales'] } })
  })

  it('refuses a config that loads a part of itself later', async () => {
    await write({ 'protobase.config.ts': "export default { jobs: () => import('./jobs') }\n" })
    await expect(readConfigFile(path.join(dir, 'protobase.config.ts'), configEnv(), importModules)).rejects.toThrow('protobase.config.ts imports "./jobs" lazily; a config is one object')
  })

  it('loads the config of a project whose tsconfig.json extends the .protobase/tsconfig.json no command has written yet', async () => {
    await write({
      'tsconfig.json': JSON.stringify({ extends: './.protobase/tsconfig.json', compilerOptions: { strict: true } }),
      'protobase.config.ts': "import { roles } from './roles'\nexport default { url: 'http://x', auth: { roles } }\n",
      'roles.ts': "export const roles = ['admin']\n",
    })
    const config = await loadSourceConfig(dir, { command: 'tool' })
    expect(config.auth).toMatchObject({ roles: ['admin'] })
    expect(JSON.parse(await readFile(path.join(dir, '.protobase/tsconfig.json'), 'utf8'))).toHaveProperty('compilerOptions')
  })

  it('reads a JSON config, with the values it takes from the environment', async () => {
    await write({ 'protobase.config.json': JSON.stringify({ url: { $env: 'URL', default: 'http://localhost:5173' }, secret: { $env: 'SECRET' }, auth: { trustedOrigins: { $env: 'ORIGINS', split: ',' } } }) })
    const file = path.join(dir, 'protobase.config.json')
    expect(await readConfigFile(file, configEnv({ SECRET: 's', ORIGINS: 'https://a.example,https://b.example' }), importModules)).toEqual({
      url: 'http://localhost:5173', secret: 's', auth: { trustedOrigins: ['https://a.example', 'https://b.example'] },
    })
    expect(await readConfigFile(file, configEnv(), importModules)).toEqual({ url: 'http://localhost:5173', auth: {} })
  })

  it('refuses each invalid source config before any extension can override it', async () => {
    await write({
      'protobase.config.ts': 'export default async () => ({ timezone: "UTC", auth: { organizations: "yes" } })',
      'extension/protobase.config.json': '{"timezone":"Unknown/Zone"}',
    })
    const extension = path.join(dir, 'extension')
    await expect(loadSourceConfig(dir, {
      command: 'build', extensions: [{ dir: extension, config: path.join(extension, 'protobase.config.json') }],
    })).rejects.toThrow(
      'Invalid config settings:\n  extension/protobase.config.json · timezone: Choose a time zone such as "UTC" or "Europe/Amsterdam".\n' +
      '  protobase.config.ts · auth.organizations: Expected an object. For example, write { enabled: true }.',
    )
  })

  it('reports misspelled module job settings with the app’s settings errors', async () => {
    await write({
      'protobase.config.ts': `export default {
        apiKeys: 'maybe',
        modules: [[{
          manifest: { package: 'fixture-modules', id: 'scheduling' },
          config: { jobs: { nightly: { shedule: '0 3 * * *' } } },
        }]],
      }`,
    })
    await expect(loadSourceConfig(dir, { command: 'tool' })).rejects.toThrow(
      'Invalid config settings:\n  protobase.config.ts · apiKeys: Expected false or an object.\n' +
      '  module "fixture-modules/scheduling" · jobs.nightly.shedule: Unknown option. Did you mean "schedule"?',
    )
  })

  it.each(['null', '[]', '"settings"'])('refuses a JSON config whose root is %s', async (input) => {
    await write({ 'protobase.config.json': input })
    await expect(readConfigFile(path.join(dir, 'protobase.config.json'), { ...configEnv(), root: dir }, importModules))
      .rejects.toThrow('protobase.config.json: Expected an object.')
  })

  it('leaves out the $schema an editor checks a JSON config with', async () => {
    await write({ 'protobase.config.json': JSON.stringify({ $schema: './node_modules/@protobase/config/schema.json', timezone: 'Europe/Amsterdam' }) })
    expect(await readConfigFile(path.join(dir, 'protobase.config.json'), configEnv(), importModules)).toEqual({ timezone: 'Europe/Amsterdam' })
  })

  it('takes the one config file, and refuses a project with both', async () => {
    await write({ 'protobase.config.json': '{}' })
    expect(configFileOf(dir)).toBe(path.join(dir, 'protobase.config.json'))
    await write({ 'protobase.config.ts': 'export default {}\n' })
    expect(() => configFileOf(dir)).toThrow('has both protobase.config.ts and protobase.config.json; a project has one config file, so remove one of them')
  })

  it('finds the code of declared jobs and write hooks by their paths, and names the file one lacks', async () => {
    await write({
      'protobase.config.json': JSON.stringify({ jobs: { 'send-invoice': { arguments: { invoiceId: 'integer' } } }, writeHooks: ['audit-sales'] }),
      'jobs/send-invoice.ts': 'export default async () => {}\n',
      'hooks/audit-sales.ts': 'export default async () => {}\n',
    })
    const config = await loadSourceConfig(dir, { command: 'tool' })
    const [job] = projectJobs(config)
    expect(job!.name).toBe('send-invoice')
    const validate = job!.options.payload!['~standard'].validate
    expect(await validate({ invoiceId: 7 })).toEqual({ value: { invoiceId: 7 } })
    expect((await validate({ invoiceId: '7' })).issues).toEqual([expect.objectContaining({ path: ['invoiceId'] })])
    expect((await validate({ invoiceId: 7, other: 1 })).issues).toHaveLength(1)
    expect((await projectOptions(config))?.writeHooks).toHaveLength(1)
    await write({ 'protobase.config.json': JSON.stringify({ jobs: { 'remind-overdue': {} } }) })
    const missing = await loadSourceConfig(dir, { command: 'tool' })
    expect(() => projectJobs(missing)).toThrow('The job "remind-overdue" of protobase.config.json has no jobs/remind-overdue.ts')
  })

  it("describes the ERP alike from its protobase.config.ts and from the same as JSON, tests/fixtures/erp-json", async () => {
    const env = { PROTOBASE_URL: 'https://erp.example.com', PROTOBASE_SECRET: 'secret', PROTOBASE_TRUSTED_ORIGINS: 'https://a.example,https://b.example' }
    const before = { ...process.env }
    Object.assign(process.env, env)
    try {
      await write({ 'protobase.config.json': await readFile(path.join(root, 'packages/cli/tests/fixtures/erp-json/protobase.config.json'), 'utf8') })
      // What the config says, apart from the folders its code is found in.
      const described = async (folder: string) => {
        const { sources: _, authFiles: __, jobs, writeHooks, ...data } = await loadSourceConfig(folder, { command: 'serve' })
        return { ...data, jobs: Object.fromEntries(Object.entries(jobs).map(([name, { declaration }]) => [name, declaration])), writeHooks: writeHooks.map(({ name }) => name) }
      }
      const json = await described(dir)
      // JSON cannot hold the ERP's modules, which are code.
      const erpConfig = path.join(root, 'tests/apps/erp/protobase.config.ts')
      await write({ 'typescript/protobase.config.ts': `import erp from ${JSON.stringify(erpConfig)}\nconst { modules, ...config } = erp\nexport default config\n` })
      expect(json).toEqual(await described(path.join(dir, 'typescript')))
      expect(json).toMatchObject({ url: 'https://erp.example.com', secret: 'secret', auth: { trustedOrigins: ['https://a.example', 'https://b.example'] } })
    } finally {
      for (const key of Object.keys(env)) if (!(key in before)) delete process.env[key]
    }
  })
})
