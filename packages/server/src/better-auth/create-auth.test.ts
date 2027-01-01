import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { betterAuthOptions, buildAuth, createAuth, type CreateAuthOptions } from './create-auth'
import { roleDefinitions } from './organizations/role-definitions'
import { resolvePlatformSignIns } from './platform-sign-in'
import { samlPlugin } from './saml-plugin'
import { resolveSamlProviders, samlDisabledPaths } from './saml-sign-in'
import { betterAuthNames } from './names/better-auth-names'
import { resolveNames } from './names/resolve-names'
import { countingLimiter } from '../limits/testing/counting-limiter'

const base: CreateAuthOptions = { database: undefined, baseURL: 'https://admin.example.com', secret: 'test-secret-test-secret-test-secret-1234' }
const resolved = { roles: ['admin', 'user'], definitions: roleDefinitions(), defaultRole: 'user', limiter: countingLimiter().limiter }
// Better Auth's plugins and the hooks are new functions on every call, so options compare by their data.
const data = (options: object) => JSON.parse(JSON.stringify(options))
const github = { github: { clientId: 'Iv1.client', clientSecret: 'client-secret' } }

describe('betterAuthOptions', () => {
  it('has no social providers and no public sign-up unless providers are given', () => {
    const options = betterAuthOptions(base, resolved)
    expect(options).not.toHaveProperty('socialProviders')
    expect(options.emailAndPassword.disableSignUp).toBe(true)
    expect(data(betterAuthOptions({ ...base, socialProviders: undefined }, resolved))).toEqual(data(options))
  })

  it('adds open sign-up only with a sign-up role and a mailer, and limits it as sign-in', () => {
    const mailer = { send: async () => {} }
    const plugins = (extra: object) => betterAuthOptions({ ...base, signInPerMinute: 7 }, { ...resolved, ...extra }).plugins.map((plugin) => plugin.id)
    expect(plugins({ mailer })).not.toContain('protobase-sign-up')
    expect(plugins({ signUpRole: 'user' })).not.toContain('protobase-sign-up')
    expect(plugins({ mailer, signUpRole: 'user' })).toContain('protobase-sign-up')
    const { customRules } = betterAuthOptions({ ...base, signInPerMinute: 7 }, resolved).rateLimit
    expect([customRules['/sign-up/send-code'], customRules['/sign-up/create']]).toEqual([{ window: 60, max: 7 }, { window: 60, max: 7 }])
  })

  it('limits setting a first password to 5 per minute and client', () => {
    expect(betterAuthOptions(base, resolved).rateLimit.customRules['/account/set-password']).toEqual({ window: 60, max: 5 })
  })

  it('leaves the reads of every page load out of the rate limit, and limits sign-in', () => {
    const { customRules } = betterAuthOptions(base, resolved).rateLimit
    expect([customRules['/get-session'], customRules['/role/current'], customRules['/token']]).toEqual([false, false, false])
    expect(customRules['/sign-in/email']).toEqual({ window: 60, max: 5 })
  })

  it('gives OTP, two-factor and password-reset routes their own tight rate limits', async () => {
    const { customRules } = betterAuthOptions(base, resolved).rateLimit
    expect(customRules['/sign-in/email-otp']).toEqual({ window: 60, max: 3 })
    expect(customRules['/email-otp/*']).toEqual({ window: 60, max: 3 })
    expect(customRules['/two-factor/*']).toEqual({ window: 60, max: 5 })
    expect(customRules['/request-password-reset']).toEqual({ window: 60, max: 3 })
    expect(customRules['/forget-password']).toEqual({ window: 60, max: 3 })
    expect(customRules['/forget-password/*']).toEqual({ window: 60, max: 3 })
    expect(customRules['/reset-password']).toEqual({ window: 60, max: 5 })
    expect(customRules['/reset-password/*']).toEqual({ window: 60, max: 5 })

    // Verify Better Auth's rate-limit matcher enforces each limit over real HTTP requests.
    const store: Record<string, Record<string, unknown>[]> = { user: [], account: [], session: [], verification: [], two_factor: [], passkey: [], sign_in_policy: [], jwks: [] }
    const options = betterAuthOptions(base, { ...resolved, limiter: countingLimiter().limiter })
    const auth = betterAuth({ ...options, database: memoryAdapter(store), advanced: { ...options.advanced, disableOriginCheck: true } })
    const hit = (path: string, method: 'GET' | 'POST', client: string) =>
      auth.handler(new Request(`${base.baseURL}/api/auth${path}`, {
        method,
        headers: { 'x-forwarded-for': client, ...(method === 'POST' && { 'content-type': 'application/json' }) },
        ...(method === 'POST' && { body: '{}' }),
      }))

    for (const [index, [path, method, max]] of ([
      ['/sign-in/email-otp', 'POST', 3],
      ['/email-otp/send-verification-otp', 'POST', 3],
      ['/two-factor/verify-totp', 'POST', 5],
      ['/two-factor/verify-otp', 'POST', 5],
      ['/two-factor/verify-backup-code', 'POST', 5],
      ['/request-password-reset', 'POST', 3],
      ['/reset-password', 'POST', 5],
      ['/reset-password/some-token', 'GET', 5],
    ] as const).entries()) {
      const client = `198.51.100.${10 + index}`
      for (let i = 0; i < max; i++) expect((await hit(path, method, client)).status, `${path} try ${i + 1}`).not.toBe(429)
      expect((await hit(path, method, client)).status, `${path} past limit`).toBe(429)
    }
  })

  it('passes the social providers through and leaves everything else as it was', () => {
    const { socialProviders, ...rest } = betterAuthOptions({ ...base, socialProviders: github }, resolved)
    expect(socialProviders).toBe(github)
    expect(data(rest)).toEqual(data(betterAuthOptions(base, resolved)))
  })

  // The account table's built-in names.
  const accountNames = betterAuthNames(resolveNames({ schema: undefined })).account

  it('leaves OAuth tokens unencrypted and adds no after-create hook by default', () => {
    const options = betterAuthOptions(base, resolved)
    expect(options.account).toEqual({ ...accountNames, accountLinking: { allowDifferentEmails: true, requireLocalEmailVerified: true } })
    expect(options.databaseHooks.user.create).not.toHaveProperty('after')
  })

  it('turns on OAuth token encryption', () => {
    const { account, ...rest } = betterAuthOptions({ ...base, encryptOAuthTokens: true }, resolved)
    expect(account).toEqual({ ...accountNames, accountLinking: { allowDifferentEmails: true, requireLocalEmailVerified: true }, encryptOAuthTokens: true })
    const { account: _, ...plain } = betterAuthOptions(base, resolved)
    expect(data(rest)).toEqual(data(plain))
  })

  it('passes the after-create hook through and keeps the role check before it', () => {
    const onUserCreated = async () => {}
    const options = betterAuthOptions({ ...base, onUserCreated }, resolved)
    expect(options.databaseHooks.user.create.after).toBe(onUserCreated)
    expect(options.databaseHooks.user.create.before).toBeTypeOf('function')
  })

  it("gives a new user the id generateUserId makes, and Better Auth's own without it", async () => {
    const user = { email: 'rep@example.com', name: 'Rep', role: 'user' }
    const before = (options: CreateAuthOptions) => betterAuthOptions(options, resolved).databaseHooks.user.create.before as (user: object, context: null) => Promise<{ data: object }>
    expect((await before({ ...base, generateUserId: async () => '42' })(user, null)).data).toEqual({ ...user, id: '42' })
    expect((await before(base)(user, null)).data).toEqual(user)
  })

  it("makes a random UUID for a new user's id with generateUserId 'uuid'", async () => {
    const before = betterAuthOptions({ ...base, generateUserId: 'uuid' }, resolved).databaseHooks.user.create.before as (user: object, context: null) => Promise<{ data: { id: string } }>
    const { data } = await before({ email: 'rep@example.com', name: 'Rep', role: 'user' }, null)
    expect(data.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  it('accepts the extra password hashes, and rehashes them on sign-in, only when asked', () => {
    const options = betterAuthOptions({ ...base, passwordHashes: ['bcrypt'] }, resolved)
    expect(options.emailAndPassword).toMatchObject({ minPasswordLength: 12, maxPasswordLength: 128, password: { verify: expect.any(Function) } })
    expect(options.plugins.map((plugin) => plugin.id)).toContain('protobase-rehash-passwords')
    const plain = betterAuthOptions(base, resolved)
    expect(plain.emailAndPassword).not.toHaveProperty('password')
    expect(plain.plugins.map((plugin) => plugin.id)).not.toContain('protobase-rehash-passwords')
  })

  it('answers each of several origins for its own host, with baseURL as issuer and passkeys on its host', () => {
    const options = betterAuthOptions(base, { ...resolved, origins: ['https://admin.shop.com'] })
    expect(options.baseURL).toEqual({ allowedHosts: ['admin.example.com', 'admin.shop.com'], fallback: 'https://admin.example.com', protocol: 'https' })
    expect(options.trustedOrigins).toEqual(expect.arrayContaining(['https://admin.example.com', 'https://admin.shop.com']))
    const jwt = options.plugins.find((plugin) => plugin.id === 'jwt') as { options?: { jwt?: { issuer?: string; audience?: string } } }
    expect(jwt.options?.jwt).toMatchObject({ issuer: 'https://admin.example.com', audience: 'https://admin.example.com' })
    const passkey = options.plugins.find((plugin) => plugin.id === 'passkey') as { options?: { rpID?: string } }
    expect(passkey.options?.rpID).toBe('admin.example.com')
  })

  it('makes new passkeys for the passkey domain and keeps the RP ID of each', () => {
    const options = betterAuthOptions(base, { ...resolved, origins: ['https://admin.shop.com'], passkeyDomain: 'admin.shop.com' })
    const passkey = options.plugins.find((plugin) => plugin.id === 'passkey')!
    expect((passkey as { options?: { rpID?: string } }).options?.rpID).toBe('admin.shop.com')
    expect(passkey.schema.passkey.fields.rpID).toMatchObject({ type: 'string', required: false, fieldName: 'rp_id' })
    expect(passkey.schema.passkey.fields.rpID.defaultValue()).toBe('admin.shop.com')
  })

  it('keeps baseURL a string on one origin', () => {
    expect(betterAuthOptions(base, resolved).baseURL).toBe('https://admin.example.com')
  })

  it("adds the platform's sign-in providers, but for any whose id the app has a provider of its own with", () => {
    const platformSignIn = resolvePlatformSignIns([{ issuer: 'https://auth.example.com', clientId: 'app', clientSecret: 'secret', provider: 'github' }], 'https://app.example.com')
    const plugins = (options: CreateAuthOptions) => betterAuthOptions(options, { ...resolved, platformSignIn }).plugins.map((plugin) => plugin.id)
    expect(plugins(base)).toContain('generic-oauth')
    expect(plugins({ ...base, socialProviders: github })).not.toContain('generic-oauth')
    expect(betterAuthOptions(base, resolved).plugins.map((plugin) => plugin.id)).not.toContain('generic-oauth')
  })

  it('refuses the pages of only the token-only providers, and takes the tokens of only those with token sign-in', () => {
    const platformSignIn = resolvePlatformSignIns([
      { issuer: 'https://auth.example.com', clientId: 'app', clientSecret: 'secret', provider: 'oidc' },
      { issuer: 'https://id.example.net', provider: 'central', tokenSignIn: true },
    ], 'https://app.example.com')
    const ids = betterAuthOptions(base, { ...resolved, platformSignIn }).plugins.map((plugin) => plugin.id)
    expect(ids).toContain('protobase-provider-pages-off')
    expect(ids.filter((id) => id === 'generic-oauth')).toHaveLength(1)
    expect(betterAuthOptions(base, { ...resolved, platformSignIn: platformSignIn.slice(0, 1) }).plugins.map((plugin) => plugin.id)).not.toContain('protobase-provider-pages-off')
  })

  it('adds the SSO plugin without its provider table, and turns off its management paths, only with SAML providers', () => {
    const saml = resolveSamlProviders([{ id: 'okta', domains: ['example.com'], idp: { metadata: '<EntityDescriptor entityID="https://idp.example.com"/>' } }], [])
    const without = betterAuthOptions(base, resolved)
    expect(without.plugins.map((plugin) => plugin.id)).not.toContain('sso')
    expect(without.disabledPaths).not.toContain('/sso/register')
    const options = betterAuthOptions(base, { ...resolved, saml, samlPlugin })
    const plugin = options.plugins.find((plugin) => plugin.id === 'sso')
    expect(plugin).toBeDefined()
    expect(plugin).not.toHaveProperty('schema')
    expect(options.plugins.map((plugin) => plugin.id)).toContain('protobase-saml-guard')
    expect(options.disabledPaths).toEqual([...without.disabledPaths, ...samlDisabledPaths])
  })
})

describe('createAuth', () => {
  it('registers the app people endpoint only when the app opts in', async () => {
    const off = createAuth({ ...base, roles: ['staff', 'customer'] })
    const on = createAuth({ ...base, roles: ['staff', 'customer'], people: ['staff'] })
    expect(off.appPeople).toBeUndefined()
    expect(off.api).not.toHaveProperty('peopleEndpoint')
    expect(on.api.peopleEndpoint.path).toBe('/organization/people')
    await expect(on.appPeople!.available()).resolves.toBe(true)
  })

  it('refuses a SAML provider with the id of a social provider', () => {
    const sso = { saml: [{ id: 'github', domains: ['example.com'], idp: { metadata: '<EntityDescriptor/>' } }] }
    expect(() => createAuth({ ...base, socialProviders: github, sso })).toThrow(/"github" is already the id of another sign-in provider/)
  })

  // GoTrue's `/authorize` starts only these, as Better Auth's social sign-ins: a SAML sign-in, whose ACS reads any
  // state, or the platform's provider must never be one.
  it('lists only the social providers as the providers GoTrue\'s /authorize starts', async () => {
    const auth = await buildAuth({
      ...base,
      mailer: false,
      operator: false,
      signInProviders: [{ issuer: 'https://idp.example.com', clientId: 'platform-client', clientSecret: 'platform-secret', provider: 'platform' }],
      socialProviders: github,
      sso: { saml: [{ id: 'okta', domains: ['example.com'], idp: { metadata: '<EntityDescriptor/>' } }] },
    })
    expect(auth.socialProviders).toEqual(['github'])
    expect(auth.samlProviders).toEqual([expect.objectContaining({ id: 'okta' })])
    expect(auth.platformSignIn).toMatchObject([{ provider: 'platform' }])
  })
})

describe('a provider of the environment that signs in devices', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const withDevices = () => {
    vi.stubEnv('PROTOBASE_SIGN_IN_PHONE_ISSUER', 'https://id.example.com')
    vi.stubEnv('PROTOBASE_SIGN_IN_PHONE_TOKENS', 'true')
    vi.stubEnv('PROTOBASE_SIGN_IN_PHONE_DEVICES', 'true')
    return vi.spyOn(console, 'warn').mockImplementation(() => {})
  }
  const options = { ...base, mailer: false as const, operator: false as const, socialProviders: github }

  it.each([{ mcp: true as const }, { signInDevices: true }])('ignores the MCP variable with only %j enabled', async (enabled) => {
    vi.stubEnv('PROTOBASE_SIGN_IN_PHONE_MCP', 'true')
    const start = () => buildAuth({ ...options, ...enabled })
    expect((await start()).mcpDevices).toEqual([])
    withDevices()
    vi.stubEnv('PROTOBASE_SIGN_IN_PHONE_CLIENT_ID', 'another-client')
    const auth = await start()
    expect(auth.mcpDevices).toEqual([])
    expect(auth.platformSignIn.map(({ provider }) => provider)).toEqual('signInDevices' in enabled ? ['phone'] : [])
  })

  it('admits only an opted-in device provider with the app origin as its client id', async () => {
    withDevices()
    const start = () => buildAuth({ ...options, mcp: true, signInDevices: true })
    expect((await start()).mcpDevices).toEqual([])
    vi.stubEnv('PROTOBASE_SIGN_IN_PHONE_MCP', 'false')
    expect((await start()).mcpDevices).toEqual([])
    vi.stubEnv('PROTOBASE_SIGN_IN_PHONE_MCP', 'true')
    expect((await start()).mcpDevices).toEqual([{ provider: 'phone', issuer: 'https://id.example.com', clientId: base.baseURL }])
    vi.stubEnv('PROTOBASE_SIGN_IN_PHONE_CLIENT_ID', 'another-client')
    await expect(start()).rejects.toThrow('the app origin as clientId')
    vi.stubEnv('PROTOBASE_SIGN_IN_PHONE_DEVICES', 'false')
    await expect(start()).rejects.toThrow('devices: true')
  })

  it('is left out while auth.signInDevices is off: the app starts, says so once, and takes no tokens of it', async () => {
    const warn = withDevices()
    const auth = createAuth(options)
    expect(auth.platformSignIn).toEqual([])
    expect(warn.mock.calls).toEqual([[expect.stringContaining('The platform sign-in provider "phone" signs in devices, which auth.signInDevices turns on')]])
    // Without a provider of token sign-in, the token sign-in plugin refuses its tokens with TOKEN_SIGN_IN_OFF.
    expect(auth.options.plugins.map((plugin) => plugin.id)).not.toContain('generic-oauth')
  })

  it('signs in devices with auth.signInDevices on, without a word', () => {
    const warn = withDevices()
    const auth = createAuth({ ...options, signInDevices: true })
    expect(auth.platformSignIn).toMatchObject([{ provider: 'phone', devices: true }])
    expect(auth.options.plugins.map((plugin) => plugin.id)).toContain('generic-oauth')
    expect(warn).not.toHaveBeenCalled()
  })
})
