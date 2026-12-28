import { decodeJwt } from 'jose'
import { Kysely, PostgresDialect, sql } from 'kysely'
import { f, resource } from '@protobase/schema'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'
import { defineTool, type McpTool } from '../src/assistant/tools'
import { betterAuthAuthenticator } from '../src/better-auth/authenticator'
import { buildAuth, type CreateAuthOptions } from '../src/better-auth/create-auth'
import { deviceStanding } from '../src/better-auth/device-standing'
import { deviceProvider } from '../src/better-auth/openid-provider/device-access'
import { sessionSid } from '../src/better-auth/openid-provider/session-ids'
import { signProviderToken } from '../src/better-auth/openid-provider/provider-tokens'
import { clockToleranceSeconds } from '../src/better-auth/sign-in-token'
import { DeviceSignInError } from '../src/better-auth/openid-provider/sign-in-device'
import { addMember, createOrganization, removeMember, setMemberRoles } from '../src/better-auth/organizations/host'
import type { AuthContext } from '../src/better-auth/organizations/store'
import { createUser, setUserBanned, setUserRole } from '../src/better-auth/users'
import { createAdmin } from '../src/create-admin'
import { storeNames } from '../src/better-auth/store/store-names'
import { logoutJobsInput } from '../src/better-auth/openid-provider/session-logouts'
import { modulesSql } from '../src/schema-modules/modules-sql'
import { startJobs } from '../src/jobs/runtime'
import type { McpWrites } from '../src/mcp/mcp-writes'
import { bodyOf, startFakeRelay } from './support/fake-relay'
import { cookieOf, password, resultOf, secret, serveMcp, type Tokens } from './support/mcp-app'
import { authenticatorCode } from './support/vault-app'

const issuer = 'https://identity.example.com'
const audience = 'https://app.example.com'
const other = 'https://other.example.com'
const provider = 'central'
const email = 'person@example.com'
const endpoint = audience + '/api/mcp'
const headers = (token: string) => ({ authorization: `Bearer ${token}` })
const request = (app: ReturnType<typeof createAdmin>, origin: string) => (path: string, body?: object, cookie?: string) =>
  app.request(origin + '/api/auth' + path, {
    method: body ? 'POST' : 'GET',
    headers: { origin, ...(cookie && { cookie }), ...(body && { 'content-type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  })

const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id)

const approval = (asked: Record<string, unknown>, message: string, action = 'accept') => {
  expect(asked).toMatchObject({ resultType: 'input_required', requestState: expect.any(String) })
  const [key] = Object.keys(asked.inputRequests as object)
  expect(asked.inputRequests).toMatchObject({ [key!]: { method: 'elicitation/create', params: { message: expect.stringContaining(message) } } })
  return { requestState: asked.requestState, inputResponses: { [key!]: { action, content: { approve: true } } } }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

// Both servers use their real handlers and signing keys. Discovery, JWKS and logout travel in process.
const pair = async ({ writes = false, tools = [], ...options }: Partial<CreateAuthOptions> & { writes?: McpWrites; tools?: McpTool[] } = {}) => {
  const parent = await openPostgresDatabase('auth')
  const local = await openPostgresDatabase('auth')
  const common = { operator: false, mailer: false, signInPerMinute: 100 } as const
  const pool = parent.pool()
  const existing = { dialect: parent.dialect, query: async (text: string, params?: readonly unknown[]) => ({ rows: (await pool.query(text, params as unknown[])).rows }) }
  const settings = { ...common, secret, baseURL: issuer, mcp: true as const, openIdProvider: { subject: 'grant' as const, audiences: [audience, other] } }
  const read = defineTool({
    name: 'read_role', description: 'Read the device role.', parameters: { type: 'object', properties: {} },
    run: async (_, { openIdProvider }): Promise<string> => {
      const bearer = await openIdProvider!.issueDeviceToken({ audience }, 'access')
      return JSON.stringify((await check(bearer)).user.roles)
    },
  })
  const server = await serveMcp(undefined, { existing, db: parent.db, resources: [], auth: settings, admin: { mcp: { tools: [read] } } })
  const { app: id, auth } = server
  await parent.exec(modulesSql({ jobs: logoutJobsInput(storeNames(auth)) }))
  const atId = request(id, issuer)
  const { id: userId } = await createUser(auth, { email, password })
  const ownerAtId = await server.signIn(email)
  const browserToken = await (await atId('/token', undefined, ownerAtId)).json() as { token: string }
  const browser = await server.authenticate(new Request(issuer, { headers: headers(browserToken.token) }))
  const devices = deviceProvider(auth)!(browser, 'function')
  const grant = async (cookie = ownerAtId, onAllow?: (consentId: string) => Promise<void>) => {
    const client = await server.register()
    const approval = await server.connect(cookie, client, { resource: auth.mcp!.resource })
    if (!approval.consentId) throw new Error('Expected Allow to name the connection')
    await onAllow?.(approval.consentId)
    const response = await server.exchange(client, approval)
    expect(response.status, await response.clone().text()).toBe(200)
    const { access_token } = await response.json() as Tokens
    return { consentId: approval.consentId, sessionId: decodeJwt(access_token).sid as string, access: access_token }
  }
  const { consentId, sessionId } = await grant()
  const connection = { provider, consentId, audience, deviceName: 'Test device' }
  const issue = (kind: 'access' | 'sign-in', changes: Partial<typeof connection> = {}) => devices.issueDeviceToken({ ...connection, ...changes }, kind)
  const connect = () => devices.signInDevice(connection)
  const token = await issue('access')

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init)
    const origin = new URL(req.url).origin
    if (origin === issuer) return id.request(req)
    if (origin === audience) return app.request(req)
    throw new Error('Unexpected origin')
  })
  if (writes) await local.exec('create table notes (id integer generated always as identity primary key, title text not null)')
  const receive = (dialect: PostgresDialect) => buildAuth({
    ...common, secret: secret + '-local', database: { type: 'postgres', dialect }, baseURL: audience,
    roles: { editor: 'Editor', reader: 'Reader' }, mcp: true, signInProviders: [{ issuer, provider, devices: true, tokenSignIn: true, mcp: true }],
    ...options,
  })
  const receiver = await receive(local.dialect)
  const authenticate = betterAuthAuthenticator({ auth: receiver })
  const mcp = authenticate.forScope('mcp', endpoint)
  const check = (bearer = token) => mcp(new Request(endpoint, { headers: headers(bearer) }))
  const action = defineTool({
    name: 'change', description: 'Requests a change.', parameters: { type: 'object', properties: {} },
    run: async (_, { approve }) => approve({ title: 'Make a change?' }),
  })
  const serve = (auth: typeof receiver, db: typeof local.db, verify = betterAuthAuthenticator({ auth })) =>
    createAdmin({ resources: writes ? [notes] : [], auth, db, authenticate: verify, options: { mcp: { writes, tools: [action, ...tools] } } })
  const app = serve(receiver, local.db, authenticate)
  const anotherInstance = async () => {
    const dialect = new PostgresDialect({ pool: local.pool() })
    return serve(await receive(dialect), new Kysely({ dialect }))
  }
  type RequestOptions = { bearer?: string; target?: string; params?: object; server?: typeof app }
  const rpc = (method: string, name?: string, { bearer = token, target = endpoint, params = {}, server = app }: RequestOptions = {}) => server.request(target, {
    method: 'POST',
    headers: {
      ...headers(bearer), host: new URL(target).host, 'content-type': 'application/json', accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2026-07-28', 'mcp-method': method, ...(name && { 'mcp-name': name }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {
      ...(name && { name, arguments: {} }), ...params,
      _meta: {
        'io.modelcontextprotocol/protocolVersion': '2026-07-28',
        'io.modelcontextprotocol/clientCapabilities': { elicitation: { form: {} } },
        'io.modelcontextprotocol/clientInfo': { name: 'client', version: '1.0.0' },
      },
    } }),
  })
  const create = (title: string, answer: object = {}, options: Pick<RequestOptions, 'bearer' | 'server'> = {}) =>
    rpc('tools/call', 'create_record', { ...options, params: { arguments: { resource: 'notes', data: { title } }, ...answer } })
  const titles = async () => (await sql`select title from notes order by id`.execute(local.db)).rows
  const atApp = request(app, audience)
  const root = 'root@example.com'
  await createUser(receiver, { email: root, password })
  const person = await createUser(receiver, { email, password, role: options.organizations ? 'user' : 'editor' })
  const owner = cookieOf(await atApp('/sign-in/email', { email, password }))
  const login = async (proof?: string) => atApp('/sign-in/social', { provider, idToken: { token: proof ?? await issue('sign-in') } })
  // Tests that need the app cookie or a particular sign-in token do the helper's last step themselves.
  const loginAsEditor = async (proof?: string) => {
    const response = await login(proof)
    expect(response.status).toBe(200)
    const cookie = cookieOf(response)
    expect((await atApp('/role/switch', { role: 'editor', initial: true }, cookie)).status).toBe(200)
    return cookie
  }
  const signOut = async (cookie = owner) => {
    const { links } = await (await atApp('/account/device-links', undefined, cookie)).json() as { links: { id: string; sessions: string[] }[] }
    expect(links).toEqual([expect.objectContaining({ device: connection.deviceName, provider, sessions: [expect.any(String)] })])
    expect((await atApp('/account/device-links/sign-out', { id: links[0]!.id }, cookie)).status).toBe(200)
  }
  const checked = async () => deviceStanding(await receiver.$context as unknown as AuthContext, receiver, provider, decodeJwt(token))
  const deadline = async () => (await sql<{ expires: Date }>`select expires_at as expires from session s join device_session d on d.session_id = s.id`.execute(local.db)).rows[0]?.expires
  const age = () => local.exec("update session set expires_at = expires_at - interval '25 hours', updated_at = updated_at - interval '25 hours' where id in (select session_id from device_session)")
  return { auth, server, settings, browser, devices, grant, userId, sessionId, connection, receiver, local, parent, atId, atApp, owner, ownerAtId, person, token, issue, login, loginAsEditor, connect, signOut, check, checked, deadline, age, authenticate, rpc, root, anotherInstance, create, titles }
}

describe.skipIf(!(await postgresTemplateReady('auth')))('provider access to a signed-in device', () => {
  it('keeps the calling tool on its connection when the approving browser signs out', async () => {
    const { auth, browser, devices, sessionId, atId, ownerAtId, grant, token, rpc, server } = await pair()
    const proof = await devices.issueDeviceToken({ audience }, 'sign-in')
    expect(decodeJwt(proof)).toMatchObject({ aud: audience, email, sid: await sessionSid(audience, browser.signIn!.session!) })
    expect(decodeJwt(token).sid).toBe(await sessionSid(audience, sessionId))
    expect(decodeJwt(proof).sub).not.toBe(decodeJwt(token).sub)
    // Only the second connection signs in, between Allow and the client redeeming the code.
    const { access } = await grant(ownerAtId, async (consentId) => {
      expect(await devices.signInDevice({ audience, provider, consentId })).toEqual({ status: 'signed-in' })
    })
    expect((await atId('/sign-out', {}, ownerAtId)).status).toBe(200)
    await expect(devices.issueDeviceToken({ audience }, 'sign-in')).rejects.toMatchObject({ status: 403 })
    const result = await resultOf(await rpc('tools/call', 'read_role', { target: auth.mcp!.resource, bearer: access, server: server.app }))
    expect(result.content).toEqual([{ type: 'text', text: '["editor"]' }])
  })

  it('offers the browser preference but keeps the choice on the device alone', async () => {
    const { devices, grant, connection, receiver, atApp, owner, connect, check, rpc, local, person } = await pair()
    await setUserRole(receiver, { email, role: 'editor,reader' })
    const switchBrowser = async (role: string) => expect((await atApp('/role/switch', { role }, owner)).status).toBe(200)
    await switchBrowser('reader')
    const pending = await connect()
    if (pending.status !== 'choose-role') throw new Error('Expected a choice of roles')
    const roles = [{ name: 'editor', label: 'Editor' }, { name: 'reader', label: 'Reader' }]
    expect(pending).toEqual({ status: 'choose-role', roles, active: 'reader', challenge: expect.any(String) })
    expect(pending.challenge).not.toContain('session_token')
    const denied = await rpc('tools/list')
    expect(denied.status).toBe(403)
    expect(await denied.json()).toMatchObject({ error: 'insufficient_scope', error_uri: 'urn:protobase:problem:device-role-required' })
    await expect(devices.chooseDeviceRole({ ...connection, consentId: (await grant()).consentId }, pending.challenge, 'editor')).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' })
    await expect(devices.sendDeviceCode(connection, pending.challenge)).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' })
    const choose = (role: string) => devices.chooseDeviceRole(connection, pending.challenge, role)
    await expect(choose('admin')).rejects.toMatchObject({ code: 'ROLE_NOT_HELD' })
    await expect(check()).rejects.toMatchObject({ status: 403, slug: 'device-role-required' })
    expect(await choose('editor')).toEqual({ status: 'signed-in' })
    await expect(choose('reader')).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' })
    expect((await sql`select last_role from "user" where id = ${person.id}`.execute(local.db)).rows).toEqual([{ last_role: 'reader' }])
    expect(await (await atApp('/role/current', undefined, owner)).json()).toEqual({ active: 'reader', roles })
    expect((await check()).user.roles).toEqual(['editor'])
    await switchBrowser('editor')
    await switchBrowser('reader')
    expect((await check()).user.roles).toEqual(['editor'])
    await setUserRole(receiver, { email, role: 'reader' })
    await expect(check()).rejects.toMatchObject({ status: 401 })
  })

  it('checks the role again at the app and leaves an abandoned choice unable to act', async () => {
    const { devices, connection, receiver, connect, check } = await pair()
    await setUserRole(receiver, { email, role: 'editor,reader' })
    const pending = await connect()
    if (pending.status !== 'choose-role') throw new Error('Expected a choice of roles')
    await setUserRole(receiver, { email, role: 'reader' })
    await expect(devices.chooseDeviceRole(connection, pending.challenge, 'editor')).rejects.toMatchObject({ code: 'ROLE_NOT_HELD' })
    await expect(check()).rejects.toMatchObject({ status: 403, slug: 'device-role-required' })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 600_000 })
    await expect(devices.chooseDeviceRole(connection, pending.challenge, 'reader')).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' })
  })

  it('keeps ordinary phone sign-in and role switching independent of the MCP requirement', async () => {
    const { receiver, atApp, login, check } = await pair()
    await setUserRole(receiver, { email, role: 'editor,reader' })
    const phone = cookieOf(await login())
    const tokenRole = async () => decodeJwt((await (await atApp('/token', undefined, phone)).json() as { token: string }).token).role
    await expect(check()).rejects.toMatchObject({ status: 403, slug: 'device-role-required' })
    expect(await tokenRole()).toBe('editor')
    expect((await atApp('/role/switch', { role: 'reader' }, phone)).status).toBe(200)
    expect(await tokenRole()).toBe('reader')
  })

  it('uses the existing second step and asks for approval for a custom tool with record writes off', async () => {
    const { devices, connection, owner, atApp, login, connect, check, rpc, signOut, person, receiver } = await pair()
    await setUserRole(receiver, { email, role: 'editor,reader' })
    const { totpURI } = await (await atApp('/two-factor/enable', { password, method: 'totp' }, owner)).json() as { totpURI: string }
    const signedIn = cookieOf(await atApp('/two-factor/verify-totp', { code: authenticatorCode(totpURI) }, owner))
    const pending = await connect()
    if (pending.status !== 'second-step') throw new Error('Expected the app to require a second step')
    expect(pending.methods).toEqual(['totp'])
    expect(JSON.parse(JSON.stringify(pending))).toEqual(pending)
    expect(pending.challenge).not.toContain('two_factor')
    await expect(devices.sendDeviceCode(connection, pending.challenge)).rejects.toMatchObject({ code: 'UNSUPPORTED_METHOD' })
    await expect(devices.verifyDeviceCode({ ...connection, audience: other }, pending.challenge, 'totp', '123456')).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' })
    expect((await rpc('tools/list')).status).toBe(401)
    await expect(devices.chooseDeviceRole(connection, pending.challenge, 'editor')).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' })
    const choice = await devices.verifyDeviceCode(connection, pending.challenge, 'totp', authenticatorCode(totpURI))
    if (choice.status !== 'choose-role') throw new Error('Expected a choice after the second step')
    await expect(check()).rejects.toMatchObject({ status: 403, slug: 'device-role-required' })
    expect(await devices.chooseDeviceRole(connection, choice.challenge, 'editor')).toEqual({ status: 'signed-in' })
    expect((await check()).user).toEqual({ id: person.id, email, roles: ['editor'] })
    const tools = await rpc('tools/list')
    expect(tools.status).toBe(200)
    const list = await tools.text()
    expect(list).toContain('"name":"list_resources"')
    expect(list).not.toContain('"name":"create_record"')
    expect(await (await rpc('tools/call', 'list_resources')).text()).toContain('"text":"[]"')
    const answer = approval(await resultOf(await rpc('tools/call', 'change')), 'Make a change?')
    await signOut(signedIn)
    expect((await rpc('tools/call', 'change', { params: answer })).status).toBe(401)
    expect((await rpc('tools/list')).status).toBe(401)
    expect((await login()).status).toBe(403)
    await expect(connect()).rejects.toMatchObject({ code: 'DEVICE_SIGNED_OUT' })
  })

  it('takes an approval once across two app instances after the device replaces its expired access token', async () => {
    const { connect, create, titles, token, issue, anotherInstance } = await pair({ writes: true })
    expect(await connect()).toEqual({ status: 'signed-in' })
    const server = await anotherInstance()
    const answer = approval(await resultOf(await create('First')), 'First')
    expect(await titles()).toEqual([])

    vi.useFakeTimers({ toFake: ['Date'], now: (decodeJwt(token).exp! + clockToleranceSeconds + 1) * 1000 })
    expect((await create('First', answer, { server })).status).toBe(401)
    const bearer = await issue('access')
    expect(bearer).not.toBe(token)
    expect(await resultOf(await create('First', answer, { bearer, server }))).toMatchObject({ resultType: 'complete' })
    expect(await resultOf(await create('First', answer, { bearer }))).toMatchObject({ resultType: 'input_required' })
    expect(await titles()).toEqual([{ title: 'First' }])
  })

  it('rejects another device of the same person, a changed call, a declined answer and a new sign-in', async () => {
    const { loginAsEditor, atApp, issue, grant, create, titles, check } = await pair({ writes: true })
    const cookie = await loginAsEditor()
    const second = { consentId: (await grant()).consentId }
    await loginAsEditor(await issue('sign-in', second))
    const bearer = await issue('access', second)
    expect((await check(bearer)).user).toEqual((await check()).user)
    const ask = async (action?: string) => approval(await resultOf(await create('First')), 'First', action)
    const answer = await ask()
    expect(await resultOf(await create('First', answer, { bearer }))).toMatchObject({ resultType: 'input_required' })
    expect(await resultOf(await create('Changed', answer))).toMatchObject({ resultType: 'input_required' })
    expect(await resultOf(await create('First', answer))).toMatchObject({ resultType: 'input_required' })
    expect(await resultOf(await create('First', await ask('decline')))).toMatchObject({ content: [{ text: expect.stringContaining('did not approve') }] })

    const pending = await ask()
    expect((await atApp('/sign-out', {}, cookie)).status).toBe(200)
    expect((await create('First', pending)).status).toBe(401)
    await loginAsEditor()
    expect(await resultOf(await create('First', pending))).toMatchObject({ resultType: 'input_required' })
    expect(await titles()).toEqual([])
  })

  it('skips approval only while the device user holds a role in rolesWithoutApproval', async () => {
    const { receiver, connect, create, titles } = await pair({ writes: { rolesWithoutApproval: ['editor'] } })
    expect(await connect()).toEqual({ status: 'signed-in' })
    expect(await resultOf(await create('Unasked'))).toMatchObject({ resultType: 'complete' })
    await setUserRole(receiver, { email, role: 'reader' })
    expect((await create('Asked')).status).toBe(401)
    expect(await connect()).toEqual({ status: 'signed-in' })
    approval(await resultOf(await create('Asked')), 'Asked')
    expect(await titles()).toEqual([{ title: 'Unasked' }])
  })

  it('requires setup and then a new sign-in with the emailed code on this device', async () => {
    const relay = await startFakeRelay()
    onTestFinished(() => relay.close())
    vi.stubEnv('PROTOBASE_SMTP_URL', relay.smtpUrl)
    vi.stubEnv('PROTOBASE_MAIL_FROM', 'noreply@app.example.com')
    const { settings, browser, devices, connection, parent, owner, atApp, connect, check } = await pair({ mailer: undefined, signInPolicy: { twoFactor: 'required' } })
    expect(await connect()).toEqual({ status: 'setup', url: audience + '/-/sign-in' })
    await expect(check()).rejects.toMatchObject({ status: 403, slug: 'sign-in-setup-required' })
    expect((await atApp('/two-factor/enable', { password, method: 'otp' }, owner)).status).toBe(200)
    await expect(check()).rejects.toMatchObject({ status: 401 })
    const pending = await connect()
    if (pending.status !== 'second-step') throw new Error('Expected the app to require a second step')
    expect(pending.methods).toEqual(['otp'])
    const { challenge } = JSON.parse(JSON.stringify(pending)) as typeof pending
    const anotherServer = await buildAuth({ ...settings, database: { type: 'postgres', dialect: parent.dialect } })
    const another = deviceProvider(anotherServer)!(browser, 'function')
    await another.sendDeviceCode(connection, challenge)
    const message = await relay.next()
    expect(message.to).toEqual([email])
    const code = /^\d{6}$/m.exec(bodyOf(message.raw))![0]
    const wrong = (code[0] === '0' ? '1' : '0') + code.slice(1)
    const refusal = await another.verifyDeviceCode(connection, challenge, 'otp', wrong).catch((error: unknown) => error)
    expect(refusal).toBeInstanceOf(DeviceSignInError)
    expect(refusal).toMatchObject({ code: 'INVALID_CODE' })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await devices.verifyDeviceCode(connection, challenge, 'otp', code)).toEqual({ status: 'signed-in' })
    await expect(devices.verifyDeviceCode(connection, challenge, 'otp', code)).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' })
    expect((await check()).user.roles).toEqual(['editor'])
  })

  it('allows ordinary device sign-in without granting MCP by default', async () => {
    const { connect, check } = await pair({ signInProviders: [{ issuer, provider, devices: true, tokenSignIn: true }] })
    expect(await connect()).toEqual({ status: 'signed-in' })
    await expect(check()).rejects.toMatchObject({ status: 401 })
  })

  it('honors a passkey requirement and only issues for the authorized session and origin', async () => {
    const { auth, server, grant, connect, check, issue } = await pair({ signInPolicy: { passkey: 'required' } })
    await expect(issue('access', { audience: 'https://unknown.example.com' })).rejects.toThrow('allowed app origin')
    // The function names a consent now. A real consent owned by somebody else must be refused.
    const stranger = 'other@example.com'
    await createUser(auth, { email: stranger, password, role: 'sales' })
    const foreign = await grant(await server.signIn(stranger))
    await expect(issue('sign-in', { consentId: foreign.consentId })).rejects.toMatchObject({ status: 403, slug: 'device-connection-required' })
    await expect(connect()).rejects.toMatchObject({ code: 'SIGN_IN_METHOD_FORBIDDEN' })
    await expect(check()).rejects.toMatchObject({ status: 401 })
  })

  it('separates ID and access tokens, origins, connections, permissions and local standing', async () => {
    const { issue, grant, token, login, loginAsEditor, connect, check, authenticate, receiver, person } = await pair()
    const proof = await issue('sign-in')
    await expect(check(token)).rejects.toMatchObject({ status: 401 })
    expect((await login(token)).status).toBe(401)
    await loginAsEditor(proof)
    const additional = audience + '/api/extra'
    await expect(authenticate.forScope('mcp', additional)(new Request(additional, { headers: headers(token) }))).rejects.toMatchObject({ status: 401 })
    expect((await login(proof)).status).toBe(401)
    await expect(check(proof)).rejects.toMatchObject({ status: 401 })
    await expect(check(await issue('access', { audience: other }))).rejects.toMatchObject({ status: 401 })
    await expect(check(await issue('access', { consentId: (await grant()).consentId }))).rejects.toMatchObject({ status: 401 })
    await expect(authenticate(new Request(audience, { headers: headers(token) }))).rejects.toMatchObject({ status: 403, slug: 'insufficient-scope' })
    expect((await check()).user).toEqual({ id: person.id, email, roles: ['editor'] })
    await setUserRole(receiver, { email, role: 'reader' })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toEqual({ status: 'signed-in' })
    expect((await check()).user.roles).toEqual(['reader'])
    // Change only the ban so the same session and token exercise the live user check.
    const { internalAdapter } = await receiver.$context
    await internalAdapter.updateUser(person.id, { banned: true, banReason: 'Disabled by an administrator', banExpires: null })
    await expect(check(token)).rejects.toMatchObject({ status: 401 })
    await internalAdapter.updateUser(person.id, { banned: false, banReason: null, banExpires: null })
    expect((await check(token)).user).toEqual({ id: person.id, email, roles: ['reader'] })

    await setUserBanned(receiver, { email, banned: true })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    await setUserBanned(receiver, { email, banned: false })
    await expect(check()).rejects.toMatchObject({ status: 401 })
  })

  it('accepts only the configured device issuer when both apps offer sign-in and MCP', async () => {
    const { auth, receiver, connect, issue, rpc } = await pair({ openIdProvider: true })
    expect(auth.mcp?.resource).toBe(issuer + '/api/mcp')
    expect(receiver.openIdProvider).toBe(true)
    expect(await connect()).toEqual({ status: 'signed-in' })
    const token = await issue('access')
    expect((await rpc('tools/list', undefined, { bearer: token })).status).toBe(200)

    // Keep the linked subject, session and audience identical. Only the issuer and signing key change.
    const local = await signProviderToken(await receiver.$context as unknown as AuthContext, { ...decodeJwt(token), iss: receiver.issuer }, 'at+jwt')
    expect((await rpc('tools/list', undefined, { bearer: local })).status).toBe(401)
    expect(() => betterAuthAuthenticator({ auth: receiver, issuer })).toThrow('An MCP device must use a separate sign-in provider')
  })

  it('uses the device issuer only at the main MCP address', async () => {
    const additional = 'https://tools.example.com/mcp'
    const { auth, receiver, token, connect, rpc } = await pair({ mcp: { additionalUrls: [additional] } })
    expect(await connect()).toEqual({ status: 'signed-in' })
    const keys = (await receiver.$context).socialProviders.find(({ id }) => id === provider)?.idToken
    if (!keys || !('jwks' in keys)) throw new Error('Expected the device provider to publish its keys')
    const lookup = vi.spyOn(keys, 'jwks')
    const addressed = await signProviderToken(await auth.$context as unknown as AuthContext, { ...decodeJwt(token), aud: additional }, 'at+jwt')
    for (const bearer of [token, addressed]) {
      const refusal = await rpc('tools/list', undefined, { bearer, target: additional })
      expect(refusal.status).toBe(401)
      expect(refusal.headers.get('www-authenticate')).toContain('https://tools.example.com/.well-known/oauth-protected-resource/mcp')
    }
    expect(lookup).not.toHaveBeenCalled()
    expect((await rpc('tools/list')).status).toBe(200)
    expect(lookup).toHaveBeenCalled()
  })

  it('tolerates clock differences only within the sign-in window, including at the MCP gate', async () => {
    const { auth, connect, token, rpc } = await pair()
    expect(await connect()).toEqual({ status: 'signed-in' })
    const now = Math.floor(Date.now() / 1000)
    const call = async (iat: number, exp: number) => {
      const shifted = await signProviderToken(await auth.$context as unknown as AuthContext, { ...decodeJwt(token), iat, exp }, 'at+jwt')
      return (await rpc('tools/list', undefined, { bearer: shifted })).status
    }
    expect(await call(now + 10, now + 120)).toBe(200)
    expect(await call(now + clockToleranceSeconds + 15, now + 120)).toBe(401)
    expect(await call(now - 120, now - 10)).toBe(200)
    expect(await call(now - 120, now - clockToleranceSeconds - 1)).toBe(401)
  })

  it('follows the same linked subject and session as the phone after either address changes', async () => {
    const { auth, atId, local, parent, person, connect, issue, check, userId, token } = await pair()
    expect(decodeJwt(token)).not.toHaveProperty('email')
    expect(await connect()).toEqual({ status: 'signed-in' })
    const cookie = cookieOf(await atId('/sign-in/email', { email, password }))
    const { session } = await (await atId('/get-session', undefined, cookie)).json() as { session: { id: string } }
    // App code cannot specify a session. Sign the same subject with a different sid to test the receiving app.
    const switched = await signProviderToken(await auth.$context as unknown as AuthContext, { ...decodeJwt(token), sid: await sessionSid(audience, session.id) }, 'at+jwt')
    await expect(check(switched)).rejects.toMatchObject({ status: 401 })
    expect((await check()).user.id).toBe(person.id)
    await sql`update "user" set email_verified = false where id = ${person.id}`.execute(local.db)
    expect((await check()).user).toEqual({ id: person.id, email, roles: ['editor'] })
    await sql`update "user" set email_verified = true, email = 'changed@example.com' where id = ${person.id}`.execute(local.db)
    expect((await check()).user).toEqual({ id: person.id, email: 'changed@example.com', roles: ['editor'] })
    await sql`update "user" set email = 'elsewhere@example.com' where id = ${userId}`.execute(parent.db)
    expect((await check(await issue('access'))).user).toEqual({ id: person.id, email: 'changed@example.com', roles: ['editor'] })
  })

  it('extends only after the refresh age and cannot recreate a session signed out after the check', async () => {
    const { connect, age, deadline, check, checked, signOut, receiver, local, authenticate, token } = await pair()
    expect(await connect()).toEqual({ status: 'signed-in' })
    const original = await deadline()
    await check()
    expect(await deadline()).toEqual(original)
    await age()
    const { expiresIn } = (await receiver.$context).sessionConfig
    const aged = await deadline()
    await expect(authenticate(new Request(audience, { headers: headers(token) }))).rejects.toMatchObject({ status: 403 })
    expect(await deadline()).toEqual(aged)
    await check()
    const extended = await deadline()
    expect(extended!.getTime()).toBeGreaterThan(aged!.getTime())
    const { rows } = await sql`select extract(epoch from expires_at - updated_at)::int as lifetime from session s join device_session d on d.session_id = s.id`.execute(local.db)
    expect(rows).toEqual([{ lifetime: expiresIn }])
    await check()
    expect(await deadline()).toEqual(extended)
    await age()
    const admitted = await checked()
    await signOut()
    await admitted.extend()
    expect(await deadline()).toBeUndefined()
    await expect(check()).rejects.toMatchObject({ status: 401 })
  })

  it('never extends an expired session even if it passed the check just before expiry', async () => {
    const { connect, local, checked, deadline, check } = await pair()
    expect(await connect()).toEqual({ status: 'signed-in' })
    const admitted = await checked()
    await local.exec("update session set expires_at = clock_timestamp() - interval '1 second' where id in (select session_id from device_session)")
    const expired = await deadline()
    await admitted.extend()
    expect(await deadline()).toEqual(expired)
    await expect(check()).rejects.toMatchObject({ status: 401 })
  })

  it('answers an app tool form on another instance with the caller’s scoped database', async () => {
    const signals: AbortSignal[] = []
    const requestedSchema = { type: 'object' as const, properties: { label: { type: 'string' as const } }, required: ['label'] }
    const tool = defineTool({
      name: 'members', description: 'Label the membership list.', parameters: { type: 'object', properties: {} },
      run: async (_, { db, signal, formAnswer }) => {
        signals.push(signal!)
        if (!formAnswer) return { message: 'Which label?', requestedSchema, state: 'members' }
        const rows = await db!.selectFrom('member').select('organization_id').distinct().execute()
        return { content: [{ type: 'text', text: String(formAnswer.content?.label) }], structuredContent: { rows, state: formAnswer.state, aborted: signal!.aborted } }
      },
    })
    const { receiver, connect, root, rpc, anotherInstance } = await pair({ organizations: {}, tools: [tool] })
    const { organization } = await createOrganization(receiver, { slug: 'one', name: 'One', owner: root })
    await addMember(receiver, { organization: organization.id, email, appRoles: ['editor'] })
    await createOrganization(receiver, { slug: 'two', name: 'Two', owner: root })
    expect(await connect()).toEqual({ status: 'signed-in' })
    const asked = await resultOf(await rpc('tools/call', 'members'))
    const [key] = Object.keys(asked.inputRequests as object)
    expect(asked.inputRequests).toEqual({ [key!]: { method: 'elicitation/create', params: { mode: 'form', message: 'Which label?', requestedSchema } } })
    const params = { requestState: asked.requestState, inputResponses: { [key!]: { action: 'accept', content: { label: 'Team' } } } }
    const result = await resultOf(await rpc('tools/call', 'members', { params, server: await anotherInstance() }))
    expect(result.content).toEqual([{ type: 'text', text: 'Team' }])
    expect(result.structuredContent).toEqual({ rows: [{ organization_id: organization.id }], state: 'members', aborted: false })
    expect((await resultOf(await rpc('tools/call', 'members', { params }))).isError).toBe(true)
    expect(signals.map((signal) => signal.aborted)).toEqual([true, true])
  })

  it('asks again if the same device switches organizations before answering', async () => {
    const { receiver, loginAsEditor, atApp, rpc, check, root } = await pair({ organizations: {} })
    const { organization: first } = await createOrganization(receiver, { slug: 'one', name: 'One', owner: root })
    await addMember(receiver, { organization: first.id, email, appRoles: ['editor'] })
    const cookie = await loginAsEditor()
    expect((await check()).organization?.id).toBe(first.id)
    const answer = approval(await resultOf(await rpc('tools/call', 'change')), 'Make a change?')

    const { organization: second } = await createOrganization(receiver, { slug: 'two', name: 'Two', owner: root })
    await addMember(receiver, { organization: second.id, email, appRoles: ['editor'] })
    expect((await atApp('/organization/switch', { organizationId: second.id }, cookie)).status).toBe(200)
    expect((await check()).organization?.id).toBe(second.id)
    expect(await resultOf(await rpc('tools/call', 'change', { params: answer }))).toMatchObject({ resultType: 'input_required' })
  })

  it('stays in its own organization and loses the rights removed there', async () => {
    const { receiver, connect, check, root } = await pair({ organizations: {} })
    await expect(connect()).rejects.toMatchObject({ code: 'ROLE_NOT_HELD' })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    const { organization } = await createOrganization(receiver, { slug: 'one', name: 'One', owner: root })
    const member = { organization: organization.id, email }
    await addMember(receiver, { ...member, appRoles: ['editor'] })
    expect(await connect()).toEqual({ status: 'signed-in' })
    expect(await check()).toMatchObject({ organization: { id: organization.id, role: 'member' }, user: { roles: ['editor'] } })
    await setMemberRoles(receiver, { ...member, appRoles: ['reader'] })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toEqual({ status: 'signed-in' })
    expect((await check()).user.roles).toEqual(['reader'])
    await removeMember(receiver, member)
    await expect(check()).rejects.toMatchObject({ status: 401 })
  })

  it('refuses the first device sign-in if sign-out wins the lock on the provider session', async () => {
    const { parent, sessionId, issue } = await pair()
    // The initial session check can still see the uncommitted deletion's old row. Registration must wait.
    const { proof } = await parent.db.transaction().execute(async (tx) => {
      await sql`delete from session where id = ${sessionId}`.execute(tx)
      const proof = issue('sign-in').catch((error: unknown) => error)
      await vi.waitFor(async () => {
        const { rows } = await sql`select count(*)::int as waiting from pg_stat_activity
          where datname = current_database() and state = 'active' and wait_event_type = 'Lock'`.execute(parent.db)
        expect(rows).toEqual([{ waiting: 1 }])
      }, { timeout: 5000 })
      return { proof }
    })
    expect(await proof).toMatchObject({ statusCode: 400, body: { error: 'invalid_grant' } })
    expect((await sql`select * from session_audience`.execute(parent.db)).rows).toEqual([])
    expect((await sql`select * from jobs.job`.execute(parent.db)).rows).toEqual([])
  })

  it('stops issuing tokens on provider sign-out and ends existing access by back-channel logout', async () => {
    const { auth, parent, connect, check, issue, atId, ownerAtId, sessionId, rpc } = await pair()
    const errors: unknown[] = []
    const runtime = await startJobs({ db: parent.db, jobs: auth.backchannelLogoutJobs, pollSeconds: 0.5, shutdownSeconds: 5, onError: (error) => errors.push(error) })
    try {
      expect(await connect()).toEqual({ status: 'signed-in' })
      expect((await check()).user.roles).toEqual(['editor'])
      const answer = approval(await resultOf(await rpc('tools/call', 'change')), 'Make a change?')
      // Sign out the connection itself. The consent lookup now refuses it before token issuance.
      expect((await atId('/account/end-session', { id: sessionId }, ownerAtId)).status).toBe(200)
      await expect(issue('access')).rejects.toMatchObject({ status: 403, slug: 'device-connection-required' })
      expect((await runtime.drain(10)).drained).toBe(true)
      expect(errors).toEqual([])
      await expect(check()).rejects.toMatchObject({ status: 401 })
      expect((await rpc('tools/call', 'change', { params: answer })).status).toBe(401)
    } finally {
      await runtime.stop()
    }
  })
})
