import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { defineModule, type ConfigEnv } from '@protobase/config'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { projectResources } from '../config/project-parts'
import { bundledConfig, bundleModule } from './load-bundle'

const things = { name: 'things' }
const files = (resources?: Record<string, unknown>) => ({ ...(resources && { resources: async () => resources }), functions: {}, modules: {} })
const module = (config: unknown, extensions: unknown[] = []) => ({ own: { config, label: 'protobase.config.ts', files: files({ things }) }, extensions, packages: {} })

describe('bundleModule', () => {
  it('accepts the config module protobase build writes, and refuses any other', () => {
    const bundle = module({})
    expect(bundleModule(bundle, 'bundle.js')).toBe(bundle)
    expect(() => bundleModule({ default: {} }, 'bundle.js')).toThrow('bundle.js is not a config module of `protobase build`; build the project again')
  })
})

describe('bundledConfig', () => {
  it('refuses a config function whose settings are invalid only when it serves', async () => {
    const bundle = bundleModule(module(({ command }: { command: string }) => command === 'build' ? {} : { jobz: {}, locale: 'xx' }), 'bundle.js')
    await expect(bundledConfig(bundle, 'build', '/srv/app')).resolves.toBeDefined()
    await expect(bundledConfig(bundle, 'serve', '/srv/app')).rejects.toThrow(
      'Invalid config settings:\n  protobase.config.ts · jobz: Unknown option. Did you mean "jobs"?\n' +
      '  protobase.config.ts · locale: Choose "en" or "nl".',
    )
  })

  it('reads the config again with the environment where it serves, and fills in the defaults', async () => {
    process.env.PROTOBASE_BUNDLE_TEST = 'nl'
    process.env.PROTOBASE_URL = 'https://shop.example.com'
    const bundle = bundleModule(module(({ env, command }: { env: Record<string, string>; command: string }) => ({ name: command, locale: env.PROTOBASE_BUNDLE_TEST })), 'bundle.js')
    const config = await bundledConfig(bundle, 'serve', '/srv/app')
    expect(config).toMatchObject({ name: 'serve', locale: 'nl', url: 'https://shop.example.com', auth: {} })
    expect(await projectResources(config)).toEqual({ things })
    delete process.env.PROTOBASE_BUNDLE_TEST
    delete process.env.PROTOBASE_URL
  })

  it('reads the environment for a module’s contributed settings without reading other module fields', async () => {
    const schedule = { $env: 'NIGHTLY_SCHEDULE' }
    const scheduled = {
      manifest: { package: 'fixture-modules', id: 'scheduling', export: 'scheduling', version: '1.0.0', protobase: '*', options: {} },
      entry: 'module.ts', options: {},
      config: { jobs: { nightly: { schedule } } },
      get internal(): never { throw new Error('module internals were read') },
    }
    const bundle = bundleModule({
      ...module({ modules: [scheduled] }),
      appModules: { 'fixture-modules/scheduling': { files: files(), sql: [], settings: {} } },
    }, 'bundle.js')
    vi.stubEnv('NIGHTLY_SCHEDULE', ' 0 3 * * * ')
    try {
      const config = await bundledConfig(bundle, 'serve', '/srv/app')
      expect(config.jobs.nightly?.declaration.schedule).toBe('0 3 * * *')
      expect(scheduled.config.jobs.nightly.schedule).toBe(schedule)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('checks requirements from parsed options against environment values and defaults at serve time', async () => {
    const notices = defineModule(import.meta.url,
      { package: 'fixtures', id: 'notices', export: 'notices', version: '1.0.0', protobase: '*' },
      z.object({ enabled: z.boolean().default(true) }),
      ({ enabled }) => ({ appSettings: enabled ? [
        { path: 'auth', reason: 'Notices go to signed-in users' },
        { path: 'locale', value: 'en', reason: 'Notice templates are in English', option: 'enabled' },
      ] : [] }),
    )
    const bundle = bundleModule({
      ...module(({ env }: ConfigEnv) => ({
        modules: [notices({ enabled: env.NOTICES_TEST_LOCALE !== 'disabled' })],
        locale: { $env: 'NOTICES_TEST_LOCALE', default: 'en' },
        ...(env.NOTICES_TEST_LOCALE === 'disabled' && { auth: false, locale: 'nl' }),
      })),
      appModules: { 'fixtures/notices': { files: files(), sql: [], settings: {} } },
    }, 'bundle.js')
    try {
      vi.stubEnv('NOTICES_TEST_LOCALE', undefined)
      await expect(bundledConfig(bundle, 'serve', '/srv/app')).resolves.toMatchObject({ auth: {}, locale: 'en' })
      vi.stubEnv('NOTICES_TEST_LOCALE', 'nl')
      await expect(bundledConfig(bundle, 'serve', '/srv/app')).rejects.toThrow('fixtures/notices needs locale to contain "en"')
      vi.stubEnv('NOTICES_TEST_LOCALE', 'disabled')
      await expect(bundledConfig(bundle, 'serve', '/srv/app')).resolves.toMatchObject({ locale: 'nl' })
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('checks conditional requirements against the app settings at startup', async () => {
    const directory = defineModule(import.meta.url,
      { package: 'fixtures', id: 'directory', export: 'directory', version: '1.0.0', protobase: '*' },
      z.object({}),
      () => ({ appSettings: [{
        path: 'auth.people',
        reason: 'People need a directory in a single workspace',
        unless: { path: 'auth.organizations.enabled', value: true },
      }] }),
    )
    const bundle = bundleModule({
      ...module(({ env }: ConfigEnv) => ({
        modules: [directory()],
        auth: { organizations: { enabled: env.DIRECTORY_TEST_ORGANIZATIONS === 'true' } },
      })),
      appModules: { 'fixtures/directory': { files: files(), sql: [], settings: {} } },
    }, 'bundle.js')
    try {
      vi.stubEnv('DIRECTORY_TEST_ORGANIZATIONS', undefined)
      await expect(bundledConfig(bundle, 'serve', '/srv/app')).rejects.toThrow('fixtures/directory needs auth.people')
      vi.stubEnv('DIRECTORY_TEST_ORGANIZATIONS', 'true')
      await expect(bundledConfig(bundle, 'serve', '/srv/app')).resolves.toMatchObject({ auth: { organizations: { enabled: true } } })
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it("keeps the bundle's folder, where the server looks for sharp", async () => {
    expect((await bundledConfig(bundleModule(module({}), 'bundle.js'), 'serve', '/srv/app')).root).toBe('/srv/app')
  })

  it('merges the extensions first, each named by its file', async () => {
    const extension = { config: {}, label: 'ext/protobase.config.ts', files: files({ theirs: { name: 'other' } }) }
    expect(Object.keys(await projectResources(await bundledConfig(bundleModule(module({}, [extension]), 'bundle.js'), 'serve', '/srv/app')))).toEqual(['ext/protobase.config.ts:theirs', 'things'])
  })

  it("accepts the default apiPath and refuses another, which the bundle's UI and manifest do not reach", async () => {
    await expect(bundledConfig(bundleModule(module({ apiPath: '/api/v1' }), 'bundle.js'), 'serve', '/')).resolves.toBeDefined()
    await expect(bundledConfig(bundleModule(module({ apiPath: '/admin/v1' }), 'bundle.js'), 'serve', '/')).rejects.toThrow(
      'apiPath is "/admin/v1"; a bundle\'s UI and manifest expect the API at /api/v1',
    )
  })
})

describe("a package the bundle's config loads", () => {
  it('comes from the bundle, else from where the server runs, and says what to do when neither has it', async () => {
    const config = await bundledConfig(bundleModule(module({}), 'bundle.js'), 'serve', '/srv/app')
    const files = config.sources.at(-1)!.files
    expect(await files.package('zod')).toHaveProperty('z')
    await expect(files.package('@acme/badges-nowhere')).rejects.toThrow('Neither the bundle nor this server carries @acme/badges-nowhere')
  })

  // A package installed where the server runs whose own dependency is not
  const broken = path.join(import.meta.dirname, 'node_modules/badges-without-dependency')
  afterEach(() => rm(path.dirname(broken), { recursive: true, force: true }))

  it('that is installed but misses a dependency of its own fails naming that one', async () => {
    await mkdir(broken, { recursive: true })
    await writeFile(path.join(broken, 'package.json'), JSON.stringify({ name: 'badges-without-dependency', type: 'module', main: 'index.js' }))
    await writeFile(path.join(broken, 'index.js'), "import '@acme/icons-nowhere'\n")
    const config = await bundledConfig(bundleModule(module({}), 'bundle.js'), 'serve', '/srv/app')
    const failure = await config.sources.at(-1)!.files.package('badges-without-dependency').catch((error: Error) => error)
    expect((failure as Error).message).toContain('@acme/icons-nowhere')
    expect((failure as Error).message).not.toContain('Neither the bundle')
  })
})

