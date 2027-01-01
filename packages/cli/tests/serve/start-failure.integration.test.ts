import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { root, runFile } from '../support/auth-project'
import { serveRuntime } from '../support/serve-runtime'

const manifest = { version: 3, builtAt: 1_800_000_000_000, server: 'protobase.config.js', public: 'public', spa: 'index.html', api: ['/api'], theme: 'protobase.theme.css', shell: { protobase: '0.0.0', paths: [], builtAt: 1_700_000_000_000 }, icons: { favicon: false, png: [] }, native: {}, changes: { resources: {} }, access: '00'.repeat(32) }
const env = { PROTOBASE_URL: 'http://localhost:1', PROTOBASE_SECRET: 'start-failure-test-secret-start-failure', DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none', PORT: '0' }

// A config module as `protobase build` writes it, around the app's own `config` and the code before it.
const configModule = (config: string, code = '') => `${code}
export const own = { config: ${config}, label: 'protobase.config.ts', files: { functions: {}, modules: {} } }
export const extensions = []
export const packages = {}
`

// The runtime as a host runs it, the image's executable in CI (support/serve-runtime.ts), on a bundle folder of its own: a failed start says by its exit code who
// must fix it, 78 for the app, any other for Protobase or the host.
describe('a failed start of protobase-serve', () => {
  let dir = ''
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-start-failure-'))
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  const serve = async (name: string, config: string, code?: string, extra: Record<string, string> = {}) => {
    const bundle = path.join(dir, name)
    await rm(bundle, { recursive: true, force: true })
    await mkdir(bundle)
    await writeFile(path.join(bundle, 'protobase.bundle.json'), JSON.stringify(manifest))
    await writeFile(path.join(bundle, 'protobase.config.js'), configModule(config, code))
    const { file, args } = serveRuntime(['serve', path.join(bundle, 'protobase.config.js')])
    return runFile(file, args, root, { ...env, ...extra })
  }

  it("exits 78 with the error's stack when the app's own code throws as the bundle loads", async () => {
    const result = await serve('throws', '{}', "throw new Error('the app broke 7f3a')")
    expect(result.stderr).toMatch(/^error: the app broke 7f3a\nError: the app broke 7f3a\n\s+at .*protobase\.config\.js/)
    expect(result.status).toBe(78)
  }, 60_000)

  it('exits 78 with the message alone when the config is not what Protobase takes', async () => {
    const result = await serve('organizations', "{ auth: { organizations: { enabled: 'yes' } } }")
    expect(result.stderr).toBe('error: Invalid config settings:\n  protobase.config.ts · auth.organizations.enabled: Expected true or false.\n')
    expect(result.status).toBe(78)
  }, 60_000)

  it('exits 78 with the message alone when the environment is not what the runtime takes', async () => {
    const result = await serve('environment', '{}', '', { PROTOBASE_JOBS: 'on' })
    expect(result.stderr).toBe('error: PROTOBASE_JOBS must be true or false, not "on"\n')
    expect(result.status).toBe(78)
  }, 60_000)

  it('exits 1 with the stack when anything else fails, such as a database it cannot reach', async () => {
    const result = await serve('internal', '{ auth: {} }')
    expect(result.stderr).toMatch(/^error: .*\n.*\n\s+at /)
    expect(result.status).toBe(1)
  }, 60_000)
})
