import { describe, expect, it } from 'vitest'
import { runtimeOptions } from './runtime-options'

describe('runtime config settings', () => {
  it('reports all invalid settings with their paths and available values', () => {
    const config = {
      apiKeys: 'maybe',
      jobz: undefined,
      notASetting: true,
      timezone: 'Somewhere/Else',
      auth: { organizations: { enabled: 'yes', creat: 'everybody' } },
      userTables: 'true',
      unsubscribe: 1,
      mailFeedback: 'yes',
    }

    expect(runtimeOptions(config, {}).issues).toEqual([
      { path: 'apiKeys', message: 'Expected false or an object.' },
      { path: 'jobz', message: 'Unknown option. Did you mean "jobs"?' },
      { path: 'notASetting', message: 'Unknown option. Remove it or use an option declared by Protobase.' },
      { path: 'timezone', message: 'Choose a time zone such as "UTC" or "Europe/Amsterdam".' },
      { path: 'auth.organizations.enabled', message: 'Expected true or false.' },
      { path: 'auth.organizations.creat', message: 'Unknown option. Did you mean "create"?' },
      { path: 'userTables', message: 'Expected true or false.' },
      { path: 'unsubscribe', message: 'Expected true or false.' },
      { path: 'mailFeedback', message: 'Expected true or false.' },
    ])
  })

  it('checks the chosen variant in a named map and explains missing or unrecognized choices', () => {
    expect(runtimeOptions({
      files: { providers: { public: { kind: 'local', dri: '/tmp' }, 'a.b': { kind: 'ftp', bucket: 'files' } } },
      jobs: { send: { arguments: { to: 'integr' } } },
    }, {}).issues).toEqual([
      { path: 'files.providers.public.dri', message: 'Unknown option. Did you mean "dir"?' },
      { path: 'files.providers.public.dir', message: 'Required. Expected text.' },
      { path: 'files.providers["a.b"].kind', message: 'Choose "local" or "s3" or "custom".' },
      { path: 'jobs.send.arguments.to', message: expect.stringContaining('"integer"') },
    ])
  })

  it('accepts scheduler time zones for the app and its jobs', () => {
    const config = { timezone: 'UTC+1', jobs: { scheduled: { timezone: 'local', schedule: '0 7 * * *' } } }
    expect(runtimeOptions(config, {})).toEqual({ value: config, issues: [] })
    config.jobs.scheduled.timezone = 'Somewhere/Else'
    expect(runtimeOptions(config, {}).issues).toEqual([
      { path: 'jobs.scheduled.timezone', message: 'Choose a time zone such as "UTC" or "Europe/Amsterdam".' },
    ])
  })

  it('uses the environment to choose a provider variant and reports that variant’s settings', () => {
    const config = { files: { providers: { public: { kind: { $env: 'PROVIDER' }, bucket: 'files' } } } }
    expect(runtimeOptions(config, { PROVIDER: 'local' }).issues).toEqual([
      { path: 'files.providers.public.bucket', message: 'Unknown option. Remove it or use an option declared by Protobase.' },
      { path: 'files.providers.public.dir', message: 'Required. Expected text.' },
    ])
    expect(runtimeOptions(config, { PROVIDER: 'ftp' }).issues).toEqual([
      { path: 'files.providers.public.kind', message: 'Choose "local" or "s3" or "custom".' },
    ])
    expect(runtimeOptions(config, { PROVIDER: 's3' })).toEqual({
      value: { files: { providers: { public: { kind: 's3', bucket: 'files' } } } },
      issues: [],
    })
  })

  it('checks the kind of code values and does not enumerate their properties', () => {
    const plugin = { get privateSetting(): never { throw new Error('plugin internals were read') } }
    const config = {
      authenticate: { apps: [{ issuer: 'https://example.test', roles: {}, keys: () => ({}) }] },
      modules: [[plugin]],
      serverPlugins: [{ package: 'plugin', settings: { arbitrary: { pluginKey: true } } }],
    }
    const result = runtimeOptions(config, {})
    expect(result.issues).toEqual([])
    expect((result.value as typeof config).modules[0]?.[0]).toBe(plugin)
    expect((result.value as typeof config).authenticate.apps[0]?.keys).toBe(config.authenticate.apps[0]?.keys)
    expect((result.value as typeof config).serverPlugins).toEqual(config.serverPlugins)
    expect(runtimeOptions({ modules: [[false]] }, {}).issues).toEqual([
      { path: 'modules[0][0]', message: 'Expected an object.' },
    ])
  })

  it('checks resolved environment values and reports malformed references without showing values', () => {
    expect(runtimeOptions({
      auth: {
        trustedOrigins: { $env: 'ORIGINS', split: ',' },
        socialProviders: { github: { clientId: { $env: 'CLIENT_ID' }, arbitrarySetting: true } },
      },
      url: { $env: 'URL', default: 'https://example.test' },
      secret: { $env: 'UNSET' },
    }, { ORIGINS: ' https://a.example, , https://b.example ', CLIENT_ID: 'test-client-id' })).toEqual({
      value: {
        auth: {
          trustedOrigins: ['https://a.example', 'https://b.example'],
          socialProviders: { github: { clientId: 'test-client-id', arbitrarySetting: true } },
        },
        url: 'https://example.test',
      },
      issues: [],
    })
    expect(runtimeOptions({
      locale: { $env: 'DUMMY', spllt: ',' },
      secret: { $env: 7 },
      userTables: { $env: 'TABLES' },
    }, { DUMMY: 'private value', TABLES: 'true' }).issues).toEqual([
      { path: 'locale.spllt', message: 'Unknown option. Did you mean "split"?' },
      { path: 'locale', message: 'Choose "en" or "nl".' },
      { path: 'secret.$env', message: 'Expected text.' },
      { path: 'userTables', message: 'Expected true or false.' },
    ])
  })

  it('keeps typed defaults and unset environment references in lists', () => {
    expect(runtimeOptions({
      auth: { $env: 'UNSET', default: { organizations: { enabled: true } } },
      userTables: { $env: 'UNSET', default: true },
      previousSecrets: [{ $env: 'UNSET' }, 'last-secret'],
      apiKeys: { $env: 'UNSET', default: false },
    }, {})).toEqual({
      value: {
        auth: { organizations: { enabled: true } },
        userTables: true,
        previousSecrets: [undefined, 'last-secret'],
        apiKeys: false,
      },
      issues: [],
    })
  })

  it('names the environment variable when a number must be read in TypeScript', () => {
    expect(runtimeOptions({
      auth: { organizations: { enabled: true, invitationDays: { $env: 'INVITATION_DAYS' } } },
    }, { INVITATION_DAYS: '7' }).issues).toEqual([{
      path: 'auth.organizations.invitationDays',
      message: '"INVITATION_DAYS" supplies text. Read a number in protobase.config.ts with Number(env.INVITATION_DAYS).',
    }])
  })

  it('checks plugin setting values at every depth', () => {
    expect(runtimeOptions({
      serverPlugins: [{ package: 'plugin', settings: { limit: NaN, limits: [NaN], nested: { limit: NaN } } }],
    }, {}).issues).toEqual([
      { path: 'serverPlugins[0].settings.limit', message: expect.stringContaining('a number') },
      { path: 'serverPlugins[0].settings.limits[0]', message: expect.stringContaining('a number') },
      { path: 'serverPlugins[0].settings.nested.limit', message: expect.stringContaining('a number') },
    ])
  })

  it('accepts additional MCP URLs and names a list entry that is not text', () => {
    const config = { auth: { mcp: { additionalUrls: ['https://other.example.com/tools'] } } }
    expect(runtimeOptions(config, {})).toEqual({ value: config, issues: [] })
    expect(runtimeOptions({ auth: { mcp: { additionalUrls: [false] } } }, {}).issues).toEqual([
      { path: 'auth.mcp.additionalUrls[0]', message: 'Expected text.' },
    ])
  })
})
