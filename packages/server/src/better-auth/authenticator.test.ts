import { base64url, calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Db } from '@protobase/query'
import { callHash, callScope } from '../mcp/mcp-call-hash'
import { recordedDb } from '../workflows/triggers/recorded-db'
import { betterAuthAuthenticator } from './authenticator'
import type { Authenticator } from '../types'
import type { AdminAuth } from './create-auth'
import { fakeAdapter } from './testing/fake-adapter'
import { newToken, tokenHash } from './personal-access-tokens/token-format'

const issuer = 'https://admin.example.com'
const resource = `${issuer}/api/mcp`

const alternate = 'https://tools.example.com/mcp'
const appKeys = await generateKeyPair('EdDSA')
const appJwk = { ...(await exportJWK(appKeys.publicKey)), alg: 'EdDSA', kid: 'app' }
const otherKeys = await generateKeyPair('EdDSA')

// The store's database DPoP proofs are claimed in: each key's first claim answers a row, as the single-use table does.
const claimedKeys = new Set<string>()
const storeDatabase = recordedDb((statement) => {
  if (!statement.sql.startsWith('insert into "limits"."single_use"')) return []
  const key = Buffer.from(statement.parameters[0] as Uint8Array).toString('hex')
  return claimedKeys.has(key) ? [] : (claimedKeys.add(key), [{ claimed: 1 }])
})

// The part of a Better Auth instance the authenticator reads: its keys, the database DPoP proofs are claimed in, and
// the store of grants, where Ana, who holds sales, allows the assistant.
const authOver = (adapter: unknown) =>
  ({
    issuer,
    mcp: { resource, resources: [resource, alternate] },
    options: { database: { db: storeDatabase.db, type: 'postgres' } },
    api: { getJwks: async () => ({ keys: [appJwk] }) },
    pinnedOrganization: async () => undefined,
    $context: Promise.resolve({ adapter }),
  }) as unknown as AdminAuth
const allowedAt = new Date(Date.now() - 60_000)
const ana = { id: 'ana', role: 'sales', banned: false, banExpires: null }
const consent = (clientId = 'assistant') => ({ id: `c-${clientId}`, userId: 'ana', clientId, createdAt: allowedAt })
const clients = () => ['assistant', 'editor'].map((clientId) => ({ clientId, clientDiscoveryId: 'dynamic', scopes: ['mcp', 'offline_access'], redirectUris: [`https://${clientId}.example.com/cb`] }))
const grants = fakeAdapter({ oauthClient: clients(), oauthConsent: [consent()], user: [ana] })

const authenticator = betterAuthAuthenticator({ auth: authOver(grants.adapter) })
const mcp = authenticator.forScope('mcp', resource)

type TokenInput = { aud?: string | string[]; typ?: string; cnf?: { jkt: string }; key?: CryptoKey; client?: string; claims?: Record<string, unknown>; exp?: string | number }
const token = ({ aud = resource, typ = 'at+jwt', cnf, key = appKeys.privateKey, client = 'assistant', claims = {}, exp = '5m' }: TokenInput = {}) =>
  new SignJWT({ standing: 'grant', role: 'sales', client_id: client, azp: client, scope: 'mcp offline_access', ...(cnf && { cnf }), ...claims })
    .setProtectedHeader({ alg: 'EdDSA', kid: 'app', typ })
    .setSubject('ana')
    .setIssuer(issuer)
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(key)

const dpopKeys = await generateKeyPair('ES256')
const dpopJwk = await exportJWK(dpopKeys.publicKey)
const jkt = await calculateJwkThumbprint(dpopJwk)
const strangerKeys = await generateKeyPair('ES256')

const ath = async (accessToken: string) => base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(accessToken))))

const proof = async (accessToken: string, { htu = resource, htm = 'POST', keys = dpopKeys, jwk = dpopJwk }: { htu?: string; htm?: string; keys?: CryptoKeyPair; jwk?: JWK } = {}) =>
  new SignJWT({ htm, htu, jti: crypto.randomUUID(), ath: await ath(accessToken) }).setProtectedHeader({ alg: 'ES256', typ: 'dpop+jwt', jwk }).setIssuedAt().sign(keys.privateKey)

const request = (authorization: string, dpop?: string) =>
  new Request(resource, { method: 'POST', headers: { authorization, ...(dpop && { dpop }) } })

// Whatever an authenticator throws, synchronously or not, as a rejection.
const refused = (authenticate: Authenticator, req: Request) => expect(Promise.resolve().then(() => authenticate(req))).rejects.toMatchObject({ status: 401 })

describe('tokens for another audience', () => {
  it("are taken by forScope with the client, and refused by the app's own API", async () => {
    const mcpToken = await token()
    expect(await mcp(request(`Bearer ${mcpToken}`))).toEqual({ user: { id: 'ana', roles: ['sales'] }, client: { id: 'assistant', scopes: ['mcp', 'offline_access'] } })
    await expect(authenticator(request(`Bearer ${mcpToken}`))).rejects.toMatchObject({ status: 403, detail: 'This access token lacks the api scope.' })
  })

  it('accepts a single OAuth audience at its own address only', async () => {
    const other = authenticator.forScope('mcp', alternate)
    const bearer = `Bearer ${await token({ aud: alternate })}`
    expect(await other(request(bearer))).toMatchObject({ client: { id: 'assistant' } })
    await refused(mcp, request(bearer))
    await refused(other, request(`Bearer ${await token()}`))
    await refused(other, request(`Bearer ${await token({ aud: [resource, alternate] })}`))
  })

  it("refuse browser tokens, another audience's, a token that is not an access token, and another key's", async () => {
    await refused(mcp, request(`Bearer ${await token({ aud: issuer, typ: 'JWT' })}`))
    await refused(mcp, request(`Bearer ${await token({ aud: `${issuer}/api/other` })}`))
    await refused(mcp, request(`Bearer ${await token({ typ: 'JWT' })}`))
    await refused(mcp, request(`Bearer ${await token({ key: otherKeys.privateKey })}`))
  })
})

const hostToken = (claims: Record<string, unknown> = {}, audience: string | string[] = issuer) =>
  new SignJWT({ standing: 'host', scope: 'api mcp', role: 'sales', rev: 0, ...claims }).setProtectedHeader({ alg: 'EdDSA', kid: 'app' })
    .setSubject('ana').setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime('5m').sign(appKeys.privateKey)

describe('host-issued tokens at MCP', () => {
  it('uses the same credential as the API and gives each token a stable client identity', async () => {
    const bearer = `Bearer ${await hostToken()}`
    expect(await authenticator(request(bearer))).toEqual({ user: { id: 'ana', roles: ['sales'] } })
    const session = await mcp(request(bearer))
    expect(session).toEqual({ user: { id: 'ana', roles: ['sales'] }, client: { id: expect.stringMatching(/^host-token:[A-Za-z0-9_-]{43}$/), scopes: ['mcp'] } })
    const approvalFor = (caller: typeof session) => callHash('write', {}, callScope(caller, new URL(resource)))
    expect(approvalFor(await mcp(request(bearer)))).toBe(approvalFor(session))
    expect(approvalFor(await mcp(request(`Bearer ${await hostToken({ rev: 1 })}`)))).not.toBe(approvalFor(session))
  })

  it('keeps the name at the API and MCP while binding approvals to one token', async () => {
    const client = { id: 'host-client:Import script', scopes: ['api', 'mcp'] }
    const issue = async (jti: string) => request(`Bearer ${await hostToken({ client_id: client.id, jti })}`)
    const first = await issue('one')
    expect((await authenticator(first)).client).toEqual(client)
    const session = await mcp(first)
    expect(session.client).toMatchObject(client)
    const approval = (caller: typeof session) => callHash('write', {}, callScope(caller, new URL(resource)))
    expect(approval(await mcp(first))).toBe(approval(session))
    expect(approval(await mcp(await issue('two')))).not.toBe(approval(session))
  })

  it('is limited to the configured MCP resource and refuses browser and unrelated JWTs', async () => {
    await refused(authenticator.forScope('mcp', alternate), request(`Bearer ${await hostToken()}`))
    await refused(authenticator.forScope('mcp', `${issuer}/another-resource`), request(`Bearer ${await hostToken()}`))
    await refused(mcp, request(`Bearer ${await hostToken({ sid: 'browser-session' })}`))
    await refused(mcp, request(`Bearer ${await hostToken({}, resource)}`))
    await refused(mcp, request(`Bearer ${await hostToken({ rev: undefined })}`))
  })

  it('refuses browser sessions in the language requested by the client', async () => {
    const store = fakeAdapter({ user: [ana], session: [{ id: 's1', userId: 'ana', expiresAt: new Date(Date.now() + 60_000) }] })
    const verify = betterAuthAuthenticator({ auth: authOver(store.adapter) }).forScope('mcp', resource)
    const req = request(`Bearer ${await hostToken({ standing: 'session', scope: 'api', sid: 's1' })}`)
    req.headers.set('accept-language', 'nl-BE, en;q=0.8')
    await expect(verify(req)).rejects.toMatchObject({ status: 403, detail: 'Dit toegangstoken heeft geen toestemming voor mcp.' })
  })

  it('checks the user like the API and needs no consent row', async () => {
    const store = fakeAdapter({ user: [{ ...ana }] })
    const authenticate = betterAuthAuthenticator({ auth: authOver(store.adapter) })
    const verify = authenticate.forScope('mcp', resource)
    const bearer = `Bearer ${await hostToken()}`
    expect(await verify(request(bearer))).toMatchObject({ user: { id: 'ana' } })
    store.tables.user![0]!.role = 'viewer'
    await refused(authenticate, request(bearer))
    await refused(verify, request(bearer))
    store.tables.user = []
    await refused(verify, request(bearer))
  })
})

describe("an MCP token's grant", () => {
  it('is read on every request: a token of a client the person no longer allows is refused at once', async () => {
    const store = fakeAdapter({ oauthClient: clients(), oauthConsent: [consent(), consent('editor')], user: [ana] })
    const verify = betterAuthAuthenticator({ auth: authOver(store.adapter) }).forScope('mcp', resource)
    const assistant = await token()
    const editor = await token({ client: 'editor' })
    expect(await verify(request(`Bearer ${assistant}`))).toMatchObject({ client: { id: 'assistant' } })
    store.tables.oauthConsent = store.tables.oauthConsent!.filter((row) => row.clientId !== 'assistant')
    await refused(verify, request(`Bearer ${assistant}`))
    expect(await verify(request(`Bearer ${editor}`))).toMatchObject({ client: { id: 'editor' } })
  })

  it('stays refused when the person allows the client again, and takes the tokens issued after', async () => {
    const store = fakeAdapter({ oauthClient: clients(), oauthConsent: [consent()], user: [ana] })
    const verify = betterAuthAuthenticator({ auth: authOver(store.adapter) }).forScope('mcp', resource)
    const before = await token()
    store.tables.oauthConsent = [{ id: 'c2', userId: 'ana', clientId: 'assistant', createdAt: new Date(Date.now() + 60_000) }]
    await refused(verify, request(`Bearer ${before}`))
    // Dated in whole seconds, as the provider dates a consent by the clock it stamps `iat` with.
    store.tables.oauthConsent = [{ id: 'c2', userId: 'ana', clientId: 'assistant', createdAt: new Date(Math.floor(Date.now() / 1000) * 1000) }]
    expect(await verify(request(`Bearer ${await token()}`))).toMatchObject({ client: { id: 'assistant' } })
  })

  it('refuses the request when the store cannot be read, never answering on the claims alone', async () => {
    const failing = { findOne: grants.adapter.findOne, findMany: async () => { throw new Error('connection lost') } }
    const verify = betterAuthAuthenticator({ auth: authOver(failing) }).forScope('mcp', resource)
    await expect(Promise.resolve().then(async () => verify(request(`Bearer ${await token()}`)))).rejects.toThrow('connection lost')
  })
})

// Ana's store as a test changes it, with every lookup counted; and the MCP authenticator over it.
const standingOf = (tables: Record<string, Record<string, unknown>[]>, organizations = false) => {
  const store = fakeAdapter({ oauthClient: clients(), oauthConsent: [consent(), consent('editor')], user: [{ ...ana }], ...tables })
  const lookups: string[] = []
  const counted = {
    findOne: async (query: { model: string }) => (lookups.push(query.model), store.adapter.findOne(query as never)),
    findMany: async (query: { model: string }) => (lookups.push(query.model), store.adapter.findMany(query as never)),
  }
  const verify = betterAuthAuthenticator({ auth: authOver(counted), organizations }).forScope('mcp', resource)
  return { store, lookups, verify, user: () => store.tables.user![0]! }
}

describe("an MCP token's user", () => {
  it('is read on every request: a lowered role ends the tokens of every client the person allowed, at once', async () => {
    const { verify, user } = standingOf({})
    const assistant = await token()
    const editor = await token({ client: 'editor' })
    expect(await verify(request(`Bearer ${assistant}`))).toMatchObject({ user: { id: 'ana', roles: ['sales'] } })
    user().role = 'accountant'
    await refused(verify, request(`Bearer ${assistant}`))
    await refused(verify, request(`Bearer ${editor}`))
  })

  it('ends with a ban, permanent or not yet run out, and stands again once it runs out', async () => {
    const { verify, user } = standingOf({})
    const bearer = `Bearer ${await token()}`
    Object.assign(user(), { banned: true, banExpires: null })
    await refused(verify, request(bearer))
    Object.assign(user(), { banExpires: new Date(Date.now() + 3_600_000) })
    await refused(verify, request(bearer))
    Object.assign(user(), { banExpires: new Date(Date.now() - 1_000) })
    expect(await verify(request(bearer))).toMatchObject({ user: { id: 'ana' } })
  })

  it('ends when the user is deleted', async () => {
    const { verify, store } = standingOf({})
    store.tables.user = []
    await refused(verify, request(`Bearer ${await token()}`))
  })

  it('must hold each role the token claims by its exact name, in either form of the claim', async () => {
    const { verify, user } = standingOf({})
    const both = `Bearer ${await token({ claims: { role: 'admin,viewer' } })}`
    user().role = 'viewer'
    await refused(verify, request(both))
    user().role = 'admin-readonly,viewer'
    await refused(verify, request(both))
    user().role = 'sales'
    await refused(verify, request(`Bearer ${await token({ claims: { role: ['sales', 'admin'] } })}`))
  })

  it('keeps only the roles the token claims when the user gains one', async () => {
    const { verify, user } = standingOf({})
    user().role = 'admin,sales'
    expect(await verify(request(`Bearer ${await token()}`))).toMatchObject({ user: { roles: ['sales'] } })
  })

  it("outlives the browser session that allowed the client, which the token's sid names", async () => {
    const { verify, lookups } = standingOf({ session: [] })
    expect(await verify(request(`Bearer ${await token({ claims: { sid: 'signed-out' } })}`))).toMatchObject({ user: { id: 'ana' } })
    expect(lookups).not.toContain('session')
  })

  it('reads no store for a token refused on its signature, audience or expiry', async () => {
    const { verify, lookups } = standingOf({})
    await refused(verify, request(`Bearer ${await token({ key: otherKeys.privateKey })}`))
    await refused(verify, request(`Bearer ${await token({ aud: `${issuer}/api/other` })}`))
    await refused(verify, request(`Bearer ${await token({ exp: Math.floor(Date.now() / 1000) - 60 })}`))
    expect(lookups).toEqual([])
  })

  it('is refused when its client, user or membership cannot be read, never answered on the claims alone', async () => {
    const lost = async () => { throw new Error('connection lost') }
    for (const lookup of ['oauthClient', 'user', 'member']) {
      const { store } = standingOf({ member: [{ id: 'm1', organizationId: '1', userId: 'ana', role: 'member', appRoles: [] }] }, true)
      const failing = { findMany: store.adapter.findMany, findOne: async (query: { model: string }) => (query.model === lookup ? lost() : store.adapter.findOne(query as never)) }
      const verify = betterAuthAuthenticator({ auth: authOver(failing), organizations: true }).forScope('mcp', resource)
      await expect(Promise.resolve().then(async () => verify(request(`Bearer ${await token({ claims: { org: '1' } })}`)))).rejects.toThrow('connection lost')
    }
  })
})

describe("an MCP token's organization", () => {
  const member = { id: 'm1', organizationId: '1', userId: 'ana', role: 'member', appRoles: ['editor'] }
  const inOne = () => token({ claims: { role: 'user', org: '1', app_roles: ['editor'] } })
  const tables = () => ({ user: [{ ...ana, role: 'user' }], member: [{ ...member }, { ...member, id: 'm2', organizationId: '2' }], organization: [{ id: '1' }, { id: '2' }] })

  it("stands while the membership of the token's own organization holds its roles", async () => {
    const { verify } = standingOf(tables(), true)
    expect(await verify(request(`Bearer ${await inOne()}`))).toMatchObject({ user: { roles: ['editor'] }, organization: { id: '1' } })
  })

  it('ends when the role is lowered there, even while another organization still gives it, whatever the request names', async () => {
    const { verify, store } = standingOf(tables(), true)
    store.tables.member![0]!.appRoles = []
    const bearer = `Bearer ${await inOne()}`
    await refused(verify, request(bearer))
    await refused(verify, new Request(`${resource}?org=2`, { method: 'POST', headers: { authorization: bearer, 'x-organization-id': '2' } }))
  })

  it('ends when the member is removed, or the organization deleted', async () => {
    const removed = standingOf(tables(), true)
    removed.store.tables.member = removed.store.tables.member!.filter((row) => row.organizationId !== '1')
    await refused(removed.verify, request(`Bearer ${await inOne()}`))
    const deleted = standingOf({ ...tables(), member: [], organization: [{ id: '2' }] }, true)
    await refused(deleted.verify, request(`Bearer ${await token({ claims: { role: 'user', org: '1' } })}`))
  })
})

describe('the memberships of a session', () => {
  const tables = () => ({ user: [{ ...ana, role: 'user' }], member: [{ id: 'm1', organizationId: '1', userId: 'ana', role: 'member', appRoles: ['sales'] }, { id: 'm2', organizationId: '2', userId: 'ana', role: 'member', appRoles: ['sales'] }], organization: [{ id: '1' }, { id: '2' }] })

  it("are read from the store for the app's own token, once a list asks, and once per request", async () => {
    const store = fakeAdapter(tables())
    const lookups: string[] = []
    const counted = { findOne: async (query: { model: string }) => (lookups.push(query.model), store.adapter.findOne(query as never)), findMany: async (query: { model: string }) => (lookups.push(query.model), store.adapter.findMany(query as never)) }
    const own = betterAuthAuthenticator({ auth: authOver(counted), organizations: true })
    const appToken = await hostToken({ role: 'user', org: '1', app_roles: ['sales'] })
    const session = await own(request(`Bearer ${appToken}`))
    const read = lookups.length
    expect(await session.memberships!()).toEqual([{ tenant: '1', roles: ['sales'] }, { tenant: '2', roles: ['sales'] }])
    await session.memberships!()
    expect(lookups.slice(read)).toEqual(['user', 'member'])
  })

  it("are not given to an outside app's token, which works in its own organization alone", async () => {
    const { verify } = standingOf(tables(), true)
    const session = await verify(request(`Bearer ${await token({ claims: { role: 'user', org: '1', app_roles: ['sales'] } })}`))
    expect(session).not.toHaveProperty('memberships')
    expect(session).not.toHaveProperty('globalRoles')
  })

  it('come with the roles held globally, never one held as a member', async () => {
    const rolesOf = async (role: string) => {
      const own = betterAuthAuthenticator({ auth: authOver(fakeAdapter({ ...tables(), user: [{ ...ana, role }] }).adapter), organizations: true })
      return (await own(request(`Bearer ${await hostToken({ role, org: '1', app_roles: ['sales'] })}`))).globalRoles!()
    }
    expect(await rolesOf('user')).toEqual([])
    expect(await rolesOf('sales')).toEqual(['sales'])
  })
})

describe('DPoP-bound tokens', () => {
  it('are refused as a bearer token', async () => {
    await refused(mcp, request(`Bearer ${await token({ cnf: { jkt } })}`))
  })

  it('are taken with a fresh proof from their key, each proof once', async () => {
    const bound = await token({ cnf: { jkt } })
    const once = await proof(bound)
    expect(await mcp(request(`DPoP ${bound}`, once))).toMatchObject({ user: { id: 'ana' } })
    await refused(mcp, request(`DPoP ${bound}`, once))
  })

  it('are refused without a proof, with another key, or with one made for another URL or method', async () => {
    const bound = await token({ cnf: { jkt } })
    await refused(mcp, request(`DPoP ${bound}`))
    await refused(mcp, request(`DPoP ${bound}`, await proof(bound, { keys: strangerKeys, jwk: await exportJWK(strangerKeys.publicKey) })))
    await refused(mcp, request(`DPoP ${bound}`, await proof(bound, { htu: `${issuer}/api/v1/companies` })))
    await refused(mcp, request(`DPoP ${bound}`, await proof(bound, { htm: 'GET' })))
  })

  it('cannot pass an unbound token off as bound', async () => {
    const unbound = await token()
    await refused(mcp, request(`DPoP ${unbound}`, await proof(unbound)))
  })
})

describe("the app's own tokens with auth.tokens", () => {
  // Ana's session s1 in the store, and a copy of the revocations that holds none of hers.
  const store = fakeAdapter({ user: [ana], session: [{ id: 's1', userId: 'ana', expiresAt: new Date(Date.now() + 3_600_000), impersonatedBy: null }] })
  const reads: string[] = []
  const revocations = { standing: async ({ userId }: { userId: string }) => (reads.push(userId), 'standing' as const) }
  const withTokens = (tokens: { check: 'revocations' | 'database'; databaseRoles: string[] }) =>
    betterAuthAuthenticator({ auth: Object.assign(authOver(store.adapter), { tokens: { ...tokens, revocations } }) })
  const own = (claims: Record<string, unknown>) => hostToken({ standing: 'session', scope: 'api', sid: 's1', rev: undefined, ...claims })

  it('checks a token with rev against the revocations, which read nothing of the store, so a token whose session is gone still works', async () => {
    const gone = fakeAdapter({ user: [ana] })
    const authenticate = betterAuthAuthenticator({ auth: Object.assign(authOver(gone.adapter), { tokens: { check: 'revocations', databaseRoles: [], revocations } }) })
    reads.length = 0
    expect(await authenticate(request(`Bearer ${await own({ rev: 0 })}`))).toMatchObject({ user: { id: 'ana', roles: ['sales'] }, signIn: { session: 's1', staff: false } })
    expect(reads).toEqual(['ana'])
  })

  it("checks in the store with check 'database', for a role databaseRoles lists, and for a token without rev", async () => {
    const gone = fakeAdapter({ user: [ana] })
    const over = (tokens: { check: 'revocations' | 'database'; databaseRoles: string[] }) => betterAuthAuthenticator({ auth: Object.assign(authOver(gone.adapter), { tokens: { ...tokens, revocations } }) })
    reads.length = 0
    await refused(over({ check: 'database', databaseRoles: [] }), request(`Bearer ${await own({ rev: 0 })}`))
    await refused(over({ check: 'revocations', databaseRoles: ['sales'] }), request(`Bearer ${await own({ rev: 0 })}`))
    await refused(over({ check: 'revocations', databaseRoles: [] }), request(`Bearer ${await own({})}`))
    expect(reads).toEqual([])
    expect(await withTokens({ check: 'database', databaseRoles: [] })(request(`Bearer ${await own({ rev: 0 })}`))).toMatchObject({ user: { id: 'ana' }, signIn: { session: 's1' } })
  })
})

describe('DPoP proofs with a JWKS URL alone', () => {
  afterEach(() => vi.restoreAllMocks())

  const remote = (db?: Db) => betterAuthAuthenticator({ jwksUrl: `${issuer}/api/auth/jwks`, issuer, ...(db && { db }) })

  it('are reserved once in the limits schema of the database given', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ keys: [appJwk] }))
    let claimed = false
    const recorded = recordedDb((statement) => (statement.sql.startsWith('insert') && !claimed ? ((claimed = true), [{ claimed: 1 }]) : []))
    const verify = remote(recorded.db).forScope('mcp', resource)
    const bound = await token({ cnf: { jkt } })
    const once = await proof(bound)
    expect(await verify(request(`DPoP ${bound}`, once))).toMatchObject({ user: { id: 'ana' } })
    await refused(verify, request(`DPoP ${bound}`, once))
    expect(recorded.statements.filter((statement) => statement.sql.startsWith('insert into "limits"."single_use"'))).toHaveLength(2)
  })

  it('need the database: forScope fails without one', () => {
    expect(() => remote().forScope('mcp', resource)).toThrow('needs `db` for MCP')
  })
})

describe('one access check', () => {
  const api = `${issuer}/api`
  const second = 'https://other.example.com:8443'
  const prefix = 'test_'
  const personal = newToken(prefix)
  const session = { id: 's1', userId: 'ana', expiresAt: new Date(Date.now() + 60_000), impersonatedBy: null }
  const credentials = [
    { name: 'browser', issue: () => hostToken({ standing: 'session', sid: session.id, scope: 'api' }), api: 200, mcp: 403, ends: 'session' },
    ...['openid', 'offline_access'].map((scope) => ({ name: scope, issue: () => hostToken({ scope }), api: 403, mcp: 403, ends: 'user' })),
    { name: 'host', issue: () => hostToken(), api: 200, mcp: 200, ends: 'user' },
    { name: 'personal', issue: () => personal, api: 200, mcp: 200, ends: 'personalAccessToken' },
    { name: 'API grant', issue: () => token({ aud: api, claims: { scope: 'api', sid: session.id } }), api: 200, mcp: 403, ends: 'oauthConsent' },
    { name: 'MCP grant', issue: () => token({ claims: { sid: session.id } }), api: 403, mcp: 200, ends: 'oauthConsent' },
  ]
  const setup = async () => {
    const row = { id: 'p1', tokenHash: await tokenHash(personal), userId: 'ana', role: 'sales', lastUsedAt: new Date() }
    const { tables, adapter } = fakeAdapter({ session: [session], user: [{ ...ana }], oauthClient: clients().map((client) => ({ ...client, scopes: ['api', ...client.scopes] })), oauthConsent: [consent()], personalAccessToken: [row] })
    const auth = Object.assign(authOver(adapter), { origins: [issuer, second], oauthApi: { resource: api }, personalAccessTokens: { prefix } })
    const check = betterAuthAuthenticator({ auth })
    return { tables, api: check.forScope('api'), mcp: check.forScope('mcp', resource), other: check.forScope('mcp', alternate) }
  }

  it('identifies a personal access token by the same id at both endpoints', async () => {
    const current = await setup()
    for (const endpoint of ['api', 'mcp'] as const) {
      const session = await current[endpoint](request(`Bearer ${personal}`))
      expect(session.client).toEqual({ id: 'personal-access-token:p1', scopes: [endpoint], expiresAt: Number.POSITIVE_INFINITY })
      expect(session.accessToken).toEqual({ id: 'p1', expiresAt: Number.POSITIVE_INFINITY })
    }
  })

  it('accepts only the matching MCP grant at an additional address when the API is enabled', async () => {
    const { other, api: verifyApi } = await setup()
    const grant = request(`Bearer ${await token({ aud: alternate })}`)
    expect(await other(grant)).toMatchObject({ client: { id: 'assistant' } })
    await expect(verifyApi(grant)).rejects.toMatchObject({ status: 403, slug: 'insufficient-scope' })
    await expect(other(request(`Bearer ${await token({ aud: api, claims: { scope: 'api' } })}`))).rejects.toMatchObject({ status: 403, slug: 'insufficient-scope' })
    await refused(other, request(`Bearer ${personal}`))
    await refused(other, request(`Bearer ${await token()}`))
  })

  for (const endpoint of ['api', 'mcp'] as const) {
    it.each(credentials)(`checks $name at ${endpoint} against its scopes and live standing`, async (entry) => {
      const current = await setup()
      const { tables } = current
      const req = request(`Bearer ${await entry.issue()}`)
      const status = () => Promise.resolve().then(() => current[endpoint](req)).then(() => 200, (error) => error.status)
      expect(await status()).toBe(entry[endpoint])
      tables.user![0]!.banned = true
      expect(await status()).toBe(401)
      tables.user = [{ ...ana, role: 'viewer' }]
      expect(await status()).toBe(401)
      tables.user = []
      expect(await status()).toBe(401)
      tables.user = [{ ...ana }]
      tables.session = []
      expect(await status()).toBe(entry.ends === 'session' ? 401 : entry[endpoint])
      tables[entry.ends] = []
      expect(await status()).toBe(401)
    })
  }

  it('uses the scopes written on each credential, even for the same standing', async () => {
    const current = await setup()
    const direct = request(`Bearer ${await hostToken({ scope: 'mcp' })}`)
    await expect(current.api(direct)).rejects.toMatchObject({ status: 403 })
    expect(await current.mcp(direct)).toMatchObject({ user: { id: 'ana' } })
    const apiOnly = request(`Bearer ${await hostToken({ scope: 'api' })}`)
    await expect(current.mcp(apiOnly)).rejects.toMatchObject({ status: 403 })
    expect(await current.api(apiOnly)).toMatchObject({ user: { id: 'ana' } })
  })

  it('rejects missing or malformed claims, unknown standing and multiple audiences at either endpoint', async () => {
    for (const claims of [{ scope: undefined }, { scope: ['api'] }, { scope: 'api unknown' }, { standing: undefined }, { standing: 'other' }, { standing: 'session' }]) {
      const req = request(`Bearer ${await hostToken(claims)}`)
      await refused(authenticator, req)
      await refused(mcp, req)
    }
    const multiple = request(`Bearer ${await hostToken({}, [issuer, resource])}`)
    await refused(authenticator, multiple)
    await refused(mcp, multiple)
  })

  it.each([issuer, second])('checks API proofs against the configured public origin behind a proxy at %s', async (origin) => {
    const current = await setup()
    const bound = await token({ aud: api, cnf: { jkt }, claims: { scope: 'api' } })
    const path = '/api/v1/companies'
    const other = origin === issuer ? second : issuer
    const call = async (target: string, htu: string) => new Request(`http://${new URL(target).host}${path}?page_size=1`, {
      method: 'POST',
      headers: { authorization: `DPoP ${bound}`, dpop: await proof(bound, { htu }), 'x-forwarded-host': new URL(other).host, 'x-forwarded-proto': 'https' },
    })
    expect(await current.api(await call(origin, origin + path))).toMatchObject({ client: { id: 'assistant' } })
    await refused(current.api, await call(origin, other + path))
    await refused(current.api, await call(origin, origin + '/api/v1'))
    await refused(current.api, await call('https://unknown.example.com', other + path))
    await refused(current.api, await call('https://other.example.com', 'https://other.example.com' + path))
  })

  it('requires a fresh proof for the actual API request path and method', async () => {
    const current = await setup()
    const bound = await token({ aud: api, cnf: { jkt }, claims: { scope: 'api' } })
    const htu = `${api}/v1/companies`
    const call = (dpop: string) => new Request(`${htu}?page_size=1`, { method: 'POST', headers: { authorization: `DPoP ${bound}`, dpop } })
    await refused(current.api, request(`Bearer ${bound}`))
    await refused(current.api, call(await proof(bound, { htu: api })))
    await refused(current.api, call(await proof(bound, { htu, htm: 'GET' })))
    const once = await proof(bound, { htu })
    expect(await current.api(call(once))).toMatchObject({ client: { id: 'assistant' } })
    await refused(current.api, call(once))
  })
})
