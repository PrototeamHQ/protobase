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
import { addMember, createOrganization, removeMember, setMemberRoles } from '../src/better-auth/organizations/host'
import type { AuthContext } from '../src/better-auth/organizations/store'
import { saveSignInPolicy } from '../src/better-auth/policy-store'
import { createUser, setUserBanned, setUserRole } from '../src/better-auth/users'
import { createAdmin } from '../src/create-admin'
import { storeNames } from '../src/better-auth/store/store-names'
import { logoutJobsInput } from '../src/better-auth/openid-provider/session-logouts'
import { modulesSql } from '../src/schema-modules/modules-sql'
import { startJobs } from '../src/jobs/runtime'
import type { McpWrites } from '../src/mcp/mcp-writes'
import { bodyOf, startFakeRelay } from './support/fake-relay'
import { cookieOf, password, resultOf, secret, serveMcp, type Tokens } from './support/mcp-app'
import { softwarePasskey } from './support/software-passkey'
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
    createAdmin({ resources: writes ? [notes] : [], auth, db, authenticate: verify, options: { supabaseApi: true, mcp: { writes, tools: [action, ...tools] } } })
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
    expect((await atApp('/role/switch', { role: 'editor' }, cookie)).status).toBe(200)
    return cookie
  }
  // The app's own page for a link: what it calls, with the cookies of the browser it is opened in, or none.
  const page = (url: string, cookie?: string) => {
    expect(url).toMatch(new RegExp(`^${audience}/-/authorize#[\\w-]{43}$`))
    let secret = new URL(url).hash.slice(1)
    const call = async (step: string, body: object = {}) => {
      const response = await atApp(`/authorize-device/${step}`, { secret, ...body }, cookie)
      expect(response.headers.getSetCookie()).toEqual([])
      const answer = await response.json() as Record<string, any>
      if (response.status === 200 && answer.secret) secret = answer.secret
      return response.status === 200 ? answer : { status: response.status, code: answer.code }
    }
    return {
      open: () => call('open'),
      sendCode: () => call('send-code'),
      code: (code: string, method = 'totp') => call('verify-code', { method, code }),
      passkeyOptions: () => call('passkey-options'),
      passkey: async (key: ReturnType<typeof softwarePasskey>, userVerified = true) => {
        const { challenge, rpId } = await call('passkey-options')
        return call('verify-passkey', { response: key.answer({ challenge, rpId, origin: audience, userVerified }) })
      },
      role: (role: string) => call('choose-role', { role }),
    }
  }
  const link = async (of: Partial<typeof connection> = {}) => {
    const answer = await devices.signInDevice({ ...connection, ...of })
    if (answer.status !== 'authorize') throw new Error('Expected a link to the app')
    return answer.url
  }
  const useAuthenticator = async (cookie = owner) => {
    const { totpURI } = await (await atApp('/two-factor/enable', { password, method: 'totp' }, cookie)).json() as { totpURI: string }
    return { totpURI, cookie: cookieOf(await atApp('/two-factor/verify-totp', { code: authenticatorCode(totpURI) }, cookie)) }
  }
  const addPasskey = async (userId = person.id) => {
    const key = softwarePasskey()
    await (await receiver.$context).adapter.create({ model: 'passkey', data: { userId, credentialID: key.id, publicKey: key.publicKey, counter: 0, deviceType: 'singleDevice', backedUp: false, transports: 'internal', createdAt: new Date(), rpID: 'app.example.com' } })
    return key
  }
  const signOut = async (cookie = owner, sessions: unknown[] = [expect.any(String)]) => {
    const { links } = await (await atApp('/account/device-links', undefined, cookie)).json() as { links: { id: string; sessions: string[] }[] }
    expect(links).toEqual([expect.objectContaining({ device: connection.deviceName, provider, sessions })])
    expect((await atApp('/account/device-links/sign-out', { id: links[0]!.id }, cookie)).status).toBe(200)
  }
  // Runs `change`, which takes a role away, with `between` once it ended the devices and before it writes. The role is
  // given back as soon as it is written, as by another change, before this one ends the devices again.
  const overlapping = async (table: 'user' | 'member', column: string, change: () => Promise<unknown>, between: () => Promise<unknown>) => {
    await local.exec(`create function give_back() returns trigger language plpgsql as $$ begin
        if pg_trigger_depth() = 1 then update "${table}" set ${column} = old.${column} where id = new.id; end if; return null; end $$;
      create trigger give_back after update of ${column} on "${table}" for each row execute function give_back()`)
    const running = await local.db.transaction().execute(async (tx) => {
      await sql`select from ${sql.table(table)} where ${sql.ref(table === 'user' ? 'id' : 'user_id')} = ${person.id} for no key update`.execute(tx)
      const changed = change()
      await expect.poll(async () => (await sql`select from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`.execute(local.db)).rows.length, { timeout: 5000 }).toBe(1)
      await between()
      return { changed }
    })
    await running.changed
    await local.exec('drop function give_back() cascade')
  }
  // Runs `change` while the store refuses to write the columns, as one that fails halfway.
  const refused = async (table: 'user' | 'member', columns: string, change: () => Promise<unknown>) => {
    await local.exec(`create function refuse() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$;
      create trigger refuse before update of ${columns} on "${table}" for each row execute function refuse()`)
    await change()
    await local.exec('drop function refuse() cascade')
  }
  const checked = async () => deviceStanding(await receiver.$context as unknown as AuthContext, receiver, provider, decodeJwt(token))
  const deadline = async () => (await sql<{ expires: Date }>`select expires_at as expires from session s join device_session d on d.session_id = s.id`.execute(local.db)).rows[0]?.expires
  const age = () => local.exec("update session set expires_at = expires_at - interval '25 hours', updated_at = updated_at - interval '25 hours' where id in (select session_id from device_session)")
  return { app, auth, server, settings, browser, devices, grant, userId, sessionId, connection, receiver, local, parent, atId, atApp, owner, ownerAtId, person, token, issue, login, loginAsEditor, connect, page, link, useAuthenticator, addPasskey, signOut, overlapping, refused, check, checked, deadline, age, authenticate, rpc, root, anotherInstance, create, titles }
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

  it("asks the person's own browser for the role, and keeps the choice on the device alone", async () => {
    const { receiver, atApp, owner, connect, page, link, check, rpc, local, person, root, overlapping } = await pair()
    await setUserRole(receiver, { email, role: 'editor,reader' })
    const switchBrowser = async (role: string) => expect((await atApp('/role/switch', { role }, owner)).status).toBe(200)
    await switchBrowser('reader')
    const url = await link()
    const shown = { device: 'Test device', seconds: 30 * 24 * 60 * 60 }
    expect(await page(url).open()).toEqual({ ...shown, step: 'sign-in', other: false })
    const stranger = page(url, cookieOf(await atApp('/sign-in/email', { email: root, password })))
    expect(await stranger.open()).toEqual({ ...shown, step: 'sign-in', other: true })
    for (const refused of [page(url), stranger]) expect(await refused.role('editor')).toEqual({ status: 403, code: 'AUTHORIZE_NOT_PROVEN' })
    // A role is all it asks, so the link gets nobody a code by email.
    expect(await page(url).sendCode()).toEqual({ status: 403, code: 'AUTHORIZE_NOT_PROVEN' })
    const mine = page(url, owner)
    const roles = [{ name: 'editor', label: 'Editor' }, { name: 'reader', label: 'Reader' }]
    expect(await mine.open()).toEqual({ ...shown, step: 'role', roles, active: 'reader' })
    expect(await mine.role('admin')).toEqual({ status: 403, code: 'ROLE_NOT_HELD' })
    expect((await rpc('tools/list')).status).toBe(401)
    expect(await mine.role('editor')).toEqual({ authorized: true })
    expect(await mine.role('reader')).toEqual({ status: 410, code: 'AUTHORIZE_LINK_ENDED' })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toEqual({ status: 'signed-in' })
    expect((await sql`select last_role from "user" where id = ${person.id}`.execute(local.db)).rows).toEqual([{ last_role: 'reader' }])
    expect(await (await atApp('/role/current', undefined, owner)).json()).toEqual({ active: 'reader', roles })
    await switchBrowser('editor')
    await switchBrowser('reader')
    expect((await check()).user.roles).toEqual(['editor'])
    // Losing the role ends it: getting it back needs a new link.
    await setUserRole(receiver, { email, role: 'reader' })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toEqual({ status: 'signed-in' })
    await setUserRole(receiver, { email, role: 'editor,reader' })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    // The session it still has goes on at once, with the role they chose now and no other.
    expect(await page(await link(), owner).role('editor')).toEqual({ authorized: true })
    expect((await check()).user.roles).toEqual(['editor'])
    // A role changed straight in the database ends it once the device is used, also while nothing else is asked.
    await sql`update "user" set role = 'reader' where id = ${person.id}`.execute(local.db)
    // The session began as a reader, so it is one again.
    expect((await check()).user.roles).toEqual(['reader'])
    await sql`update "user" set role = 'editor,reader' where id = ${person.id}`.execute(local.db)
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await page(await link(), owner).role('editor')).toEqual({ authorized: true })
    // The app's own change ends it at once, though the device asked for nothing while the role was gone.
    await setUserRole(receiver, { email, role: 'reader' })
    await setUserRole(receiver, { email, role: 'editor,reader' })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toMatchObject({ status: 'authorize' })
    // Also when they authorize it again as the role goes, and another change gives that back before this one is through.
    expect(await page(await link(), owner).role('editor')).toEqual({ authorized: true })
    expect(await connect()).toEqual({ status: 'signed-in' })
    await overlapping('user', 'role', () => setUserRole(receiver, { email, role: 'reader' }), async () => expect(await page(await link(), owner).role('editor')).toEqual({ authorized: true }))
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toMatchObject({ status: 'authorize' })
  })

  it('checks the role again at the app, and ends a link after ten minutes', async () => {
    const { receiver, owner, page, link, check } = await pair()
    await setUserRole(receiver, { email, role: 'editor,reader' })
    const mine = page(await link(), owner)
    await setUserRole(receiver, { email, role: 'reader' })
    expect(await mine.role('editor')).toMatchObject({ status: 403 })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    await setUserRole(receiver, { email, role: 'editor,reader' })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 600_000 })
    expect(await mine.role('editor')).toEqual({ status: 410, code: 'AUTHORIZE_LINK_ENDED' })
  })

  it('keeps ordinary phone sign-in and role switching independent of the MCP requirement', async () => {
    const { receiver, atApp, login, check } = await pair()
    await setUserRole(receiver, { email, role: 'editor,reader' })
    const phone = cookieOf(await login())
    const tokenRole = async () => decodeJwt((await (await atApp('/token', undefined, phone)).json() as { token: string }).token).role
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await tokenRole()).toBe('editor')
    expect((await atApp('/role/switch', { role: 'reader' }, phone)).status).toBe(200)
    expect(await tokenRole()).toBe('reader')
  })

  it('takes the second step on the page, then the role, and asks for approval for a custom tool with record writes off', async () => {
    const { receiver, atApp, login, connect, page, link, useAuthenticator, check, rpc, signOut, person, root } = await pair()
    await setUserRole(receiver, { email, role: 'editor,reader' })
    const { totpURI, cookie: signedIn } = await useAuthenticator()
    const other = await useAuthenticator(cookieOf(await atApp('/sign-in/email', { email: root, password })))
    const url = await link()
    const [first, second] = [page(url), page(await link(), other.cookie)]
    expect(await first.open()).toEqual({ device: 'Test device', seconds: 30 * 24 * 60 * 60, step: 'prove', codes: ['totp'], passkey: true })
    expect((await rpc('tools/list')).status).toBe(401)
    // Their own session is not their second step, nor is anyone else's code.
    expect(await page(url, signedIn).role('editor')).toEqual({ status: 403, code: 'AUTHORIZE_NOT_PROVEN' })
    expect(await second.code(authenticatorCode(other.totpURI))).toEqual({ status: 401, code: 'INVALID_CODE' })
    const choice = await first.code(authenticatorCode(totpURI))
    expect(choice).toEqual({ secret: expect.any(String), roles: [{ name: 'editor', label: 'Editor' }, { name: 'reader', label: 'Reader' }], active: 'editor' })
    // The link is used up, and so is the other one of the device.
    for (const used of [page(url), second]) expect(await used.open()).toEqual({ status: 410, code: 'AUTHORIZE_LINK_ENDED' })
    expect(await first.open()).toMatchObject({ step: 'role' })
    expect(await first.role('editor')).toEqual({ authorized: true })
    expect((await (await atApp('/get-session', undefined, other.cookie)).json() as { user: { email: string } }).user.email).toBe(root)
    expect(await connect()).toEqual({ status: 'signed-in' })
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

  it('leads through setup, then takes the emailed code, sent only when asked and a few times', async () => {
    const relay = await startFakeRelay()
    onTestFinished(() => relay.close())
    vi.stubEnv('PROTOBASE_SMTP_URL', relay.smtpUrl)
    vi.stubEnv('PROTOBASE_MAIL_FROM', 'noreply@app.example.com')
    const { owner, atApp, connect, page, link, check } = await pair({ mailer: undefined, signInPolicy: { twoFactor: 'required' } })
    const url = await link()
    expect(await page(url).open()).toMatchObject({ step: 'sign-in', other: false })
    expect(await page(url, owner).open()).toMatchObject({ step: 'set-up' })
    expect(await page(url, owner).role('editor')).toEqual({ status: 403, code: 'AUTHORIZE_NOT_PROVEN' })
    expect((await atApp('/two-factor/enable', { password, method: 'otp' }, owner)).status).toBe(200)
    await expect(check()).rejects.toMatchObject({ status: 401 })
    // The same link goes on once they set it up.
    const mine = page(url)
    expect(await mine.open()).toMatchObject({ step: 'prove', codes: ['otp'] })
    expect(await mine.sendCode()).toEqual({ sent: true })
    const message = await relay.next()
    expect(message.to).toEqual([email])
    const code = /^\d{6}$/m.exec(bodyOf(message.raw))![0]
    const wrong = (code[0] === '0' ? '1' : '0') + code.slice(1)
    expect(await mine.code(wrong, 'otp')).toEqual({ status: 401, code: 'INVALID_CODE' })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await mine.code(code, 'otp')).toEqual({ authorized: true })
    expect(await mine.code(code, 'otp')).toEqual({ status: 410, code: 'AUTHORIZE_LINK_ENDED' })
    expect(await connect()).toEqual({ status: 'signed-in' })
    expect((await check()).user.roles).toEqual(['editor'])
  })

  it('asks on the page for the passkey the app requires since the code', async () => {
    const { receiver, connect, page, link, useAuthenticator, addPasskey, check, person } = await pair()
    await setUserRole(receiver, { email, role: 'editor,reader' })
    const { totpURI } = await useAuthenticator()
    const key = await addPasskey()
    const mine = page(await link())
    expect(await mine.code(authenticatorCode(totpURI))).toMatchObject({ active: 'editor' })
    await saveSignInPolicy((await receiver.$context).adapter, { ...receiver.signInPolicy, passkey: 'required' }, person.id)
    expect(await mine.role('editor')).toEqual({ status: 403, code: 'AUTHORIZE_NOT_PROVEN' })
    expect(await mine.open()).toMatchObject({ step: 'prove', codes: [], passkey: true })
    expect(await mine.passkey(key)).toMatchObject({ active: 'editor' })
    expect(await mine.role('editor')).toEqual({ authorized: true })
    expect(await connect()).toEqual({ status: 'signed-in' })
    expect((await check()).user.roles).toEqual(['editor'])
  })

  it('ends before a role is taken away or a ban is written, so failing halfway leaves nothing behind', async () => {
    const { receiver, atApp, owner, connect, page, link, check, root, person, refused } = await pair()
    await setUserRole(receiver, { email: root, role: 'admin' })
    await setUserRole(receiver, { email, role: 'editor,reader' })
    const admin = cookieOf(await atApp('/sign-in/email', { email: root, password }))
    const take = (cookie: string) => atApp('/admin/set-role', { userId: person.id, role: 'reader' }, cookie)
    const authorize = async () => {
      expect(await page(await link(), owner).role('editor')).toEqual({ authorized: true })
      expect(await connect()).toEqual({ status: 'signed-in' })
      await check()
    }
    await authorize()
    // Someone who may not take a role away ends nothing.
    expect((await take(owner)).status).toBe(403)
    await check()
    for (const change of [
      () => expect(setUserRole(receiver, { email, role: 'reader' })).rejects.toThrow('refused'),
      () => expect(setUserBanned(receiver, { email, banned: true })).rejects.toThrow('refused'),
      async () => expect((await take(admin)).status).toBe(500),
      async () => expect((await atApp('/admin/ban-user', { userId: person.id }, admin)).status).toBe(500),
    ]) {
      await refused('user', 'role, banned', change)
      await expect(check()).rejects.toMatchObject({ status: 401 })
      await authorize()
    }
  })

  it('ends before the roles of a member are taken away, so failing halfway leaves nothing behind', async () => {
    const { receiver, atApp, owner, connect, page, link, check, root, person, local, refused } = await pair({ organizations: {} })
    const { organization } = await createOrganization(receiver, { slug: 'one', name: 'One', owner: root })
    const member = { organization: organization.id, email }
    await addMember(receiver, { ...member, appRoles: ['editor', 'reader'] })
    const { id: memberId } = (await sql<{ id: string }>`select id from member where user_id = ${person.id}`.execute(local.db)).rows[0]!
    const admin = cookieOf(await atApp('/sign-in/email', { email: root, password }))
    const take = (cookie: string) => atApp('/organization/set-app-roles', { memberId, appRoles: ['reader'] }, cookie)
    const authorize = async () => {
      expect(await page(await link(), owner).role('editor')).toEqual({ authorized: true })
      expect(await connect()).toEqual({ status: 'signed-in' })
      await check()
    }
    await authorize()
    expect((await take(owner)).status).toBe(403)
    await check()
    for (const change of [
      () => expect(setMemberRoles(receiver, { ...member, appRoles: ['reader'] })).rejects.toThrow('refused'),
      async () => expect((await take(admin)).status).toBe(500),
    ]) {
      await refused('member', 'app_roles', change)
      await expect(check()).rejects.toMatchObject({ status: 401 })
      await authorize()
    }
  })

  it('ends what a code proved once the app requires a passkey, also for someone who has none yet', async () => {
    const { receiver, connect, page, link, useAuthenticator, check, person } = await pair()
    const { totpURI } = await useAuthenticator()
    const { adapter } = await receiver.$context
    const setPasskeys = (passkey: 'allowed' | 'required') => saveSignInPolicy(adapter, { ...receiver.signInPolicy, passkey }, person.id)
    expect(await page(await link()).code(authenticatorCode(totpURI))).toEqual({ authorized: true })
    expect(await connect()).toEqual({ status: 'signed-in' })
    await check()
    await setPasskeys('required')
    await expect(check()).rejects.toMatchObject({ status: 403, slug: 'sign-in-setup-required' })
    await setPasskeys('allowed')
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toMatchObject({ status: 'authorize' })
  })

  it('asks for proof again when the passkey is removed before the role is chosen', async () => {
    const { receiver, connect, page, link, addPasskey, person } = await pair({ signInPolicy: { passkey: 'required' } })
    await setUserRole(receiver, { email, role: 'editor,reader' })
    const [removed, kept] = [await addPasskey(), await addPasskey()]
    const mine = page(await link())
    expect(await mine.passkey(removed)).toMatchObject({ active: 'editor' })
    await (await receiver.$context).adapter.delete({ model: 'passkey', where: [{ field: 'credentialID', value: removed.id }, { field: 'userId', value: person.id }] })
    expect(await mine.role('editor')).toEqual({ status: 403, code: 'AUTHORIZE_NOT_PROVEN' })
    expect(await mine.open()).toMatchObject({ step: 'prove', passkey: true })
    expect(await mine.passkey(kept)).toMatchObject({ active: 'editor' })
    expect(await mine.role('editor')).toEqual({ authorized: true })
    expect(await connect()).toEqual({ status: 'signed-in' })
  })

  it('names only the refusals it knows of the app', async () => {
    const { connect } = await pair()
    for (const [code, shown] of [['ROLE_NOT_HELD', 'ROLE_NOT_HELD'], ['constructor', 'SIGN_IN_FAILED']]) {
      vi.stubGlobal('fetch', async () => Response.json({ code }, { status: 403 }))
      await expect(connect()).rejects.toMatchObject({ code: shown })
    }
  })

  it('counts a passkey no longer once the app turns passkeys off, and not again after', async () => {
    const { receiver, connect, page, link, useAuthenticator, addPasskey, check, person } = await pair()
    await setUserRole(receiver, { email, role: 'editor,reader' })
    await useAuthenticator()
    const key = await addPasskey()
    const { adapter } = await receiver.$context
    const setPasskeys = (passkey: 'allowed' | 'forbidden') => saveSignInPolicy(adapter, { ...receiver.signInPolicy, passkey }, person.id)
    const mine = page(await link())
    expect(await mine.passkey(key)).toMatchObject({ active: 'editor' })
    await setPasskeys('forbidden')
    expect(await mine.role('editor')).toEqual({ status: 403, code: 'AUTHORIZE_NOT_PROVEN' })
    expect(await mine.open()).toMatchObject({ step: 'prove', codes: ['totp'], passkey: false })
    await setPasskeys('allowed')
    expect(await mine.role('editor')).toEqual({ authorized: true })
    expect(await connect()).toEqual({ status: 'signed-in' })
    expect((await check()).user.roles).toEqual(['editor'])
    await setPasskeys('forbidden')
    await expect(check()).rejects.toMatchObject({ status: 401 })
    await setPasskeys('allowed')
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toMatchObject({ status: 'authorize' })
  })

  it('counts tries per device over all its links', async () => {
    const { page, link, useAuthenticator, grant } = await pair()
    const { totpURI } = await useAuthenticator()
    for (let n = 0; n < 5; n++) expect(await page(await link()).code('000000')).toEqual({ status: 401, code: 'INVALID_CODE' })
    expect(await page(await link()).code(authenticatorCode(totpURI))).toEqual({ status: 429, code: 'AUTHORIZE_TRIES_SPENT' })
    // Another device of the person has tries of its own.
    expect(await page(await link({ consentId: (await grant()).consentId })).code(authenticatorCode(totpURI))).toEqual({ authorized: true })
  })

  it('outlives the session for as long as it was given, and then asks again', async () => {
    const { connect, page, link, useAuthenticator, check, local } = await pair()
    const { totpURI } = await useAuthenticator()
    expect(await page(await link()).code(authenticatorCode(totpURI))).toEqual({ authorized: true })
    expect(await connect()).toEqual({ status: 'signed-in' })
    await local.exec('delete from session where id in (select session_id from device_session)')
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toEqual({ status: 'signed-in' })
    expect((await check()).user.roles).toEqual(['editor'])
    await local.exec("update verification set expires_at = now() where identifier like 'protobase-device-%'")
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toMatchObject({ status: 'authorize' })
  })

  it('ends with whatever secures the account, and with the device', async () => {
    const { receiver, atApp, connect, page, link, useAuthenticator, check, signOut, local } = await pair()
    let { totpURI, cookie } = await useAuthenticator()
    const authorize = async () => {
      expect(await page(await link()).code(authenticatorCode(totpURI))).toEqual({ authorized: true })
      expect(await connect()).toEqual({ status: 'signed-in' })
      await check()
    }
    const ended = async () => {
      await expect(check()).rejects.toMatchObject({ status: 401 })
      expect(await connect()).toMatchObject({ status: 'authorize' })
    }
    await authorize()
    const off = await atApp('/two-factor/disable', { password }, cookie)
    expect(off.status).toBe(200)
    ;({ totpURI, cookie } = await useAuthenticator(cookieOf(off)))
    await ended()

    await authorize()
    expect((await atApp('/revoke-other-sessions', {}, cookie)).status).toBe(200)
    await ended()
    // A link made just before the app forgets that end works for its own ten minutes.
    await local.exec("update verification set expires_at = now() + interval '5 seconds' where identifier like 'protobase-device-%'")
    const late = page(await link())
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 })
    expect(await late.open()).toMatchObject({ step: 'prove' })
    vi.useRealTimers()

    await authorize()
    await setUserBanned(receiver, { email, banned: true })
    await setUserBanned(receiver, { email, banned: false })
    await ended()

    const pending = page(await link())
    const first = cookieOf(await atApp('/sign-in/email', { email, password }))
    await signOut(cookieOf(await atApp('/two-factor/verify-totp', { code: authenticatorCode(totpURI) }, first)), [])
    expect(await pending.open()).toEqual({ status: 410, code: 'AUTHORIZE_LINK_ENDED' })
    await expect(connect()).rejects.toMatchObject({ code: 'DEVICE_SIGNED_OUT' })
  })

  it('ends before the sessions and the password change of the Supabase-compatible API, so a failure leaves no access', async () => {
    const { app, connect, page, link, useAuthenticator, check, local } = await pair()
    const goTrue = (path: string, method: string, body?: object, token?: string) =>
      app.request(`${audience}/api/sb/auth/v1${path}`, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, ...(body && { body: JSON.stringify(body) }) })
    const { access_token } = await (await goTrue('/token?grant_type=password', 'POST', { email, password })).json() as { access_token: string }
    const { totpURI } = await useAuthenticator()
    expect(await page(await link()).code(authenticatorCode(totpURI))).toEqual({ authorized: true })
    expect(await connect()).toEqual({ status: 'signed-in' })
    const kept = async () => (await sql`select (select count(*)::int from session) as sessions, (select string_agg(password, ',' order by id) from account) as passwords`.execute(local.db)).rows
    const before = await kept()
    await local.exec("create function refuse() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$; create trigger refuse before delete on verification for each row when (old.identifier like 'protobase-device-%') execute function refuse()")
    expect((await goTrue('/logout?scope=others', 'POST', undefined, access_token)).status).toBe(500)
    expect((await goTrue('/user', 'PUT', { password: 'another long password' }, access_token)).status).toBe(500)
    expect(await kept()).toEqual(before)
    await local.exec('drop trigger refuse on verification')
    expect((await goTrue('/logout?scope=others', 'POST', undefined, access_token)).status).toBe(204)
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toMatchObject({ status: 'authorize' })
  })

  it('allows ordinary device sign-in without granting MCP by default', async () => {
    const { connect, check } = await pair({ signInProviders: [{ issuer, provider, devices: true, tokenSignIn: true }] })
    expect(await connect()).toEqual({ status: 'signed-in' })
    await expect(check()).rejects.toMatchObject({ status: 401 })
  })

  it('only issues for the authorized session and origin', async () => {
    const { auth, server, grant, issue } = await pair()
    await expect(issue('access', { audience: 'https://unknown.example.com' })).rejects.toThrow('allowed app origin')
    // The function names a consent now. A real consent owned by somebody else must be refused.
    const stranger = 'other@example.com'
    await createUser(auth, { email: stranger, password, role: 'sales' })
    const foreign = await grant(await server.signIn(stranger))
    await expect(issue('sign-in', { consentId: foreign.consentId })).rejects.toMatchObject({ status: 403, slug: 'device-connection-required' })
  })

  it("takes only the person's own passkey where the app requires one, and stops with that passkey", async () => {
    const { receiver, owner, connect, page, link, addPasskey, check, root, login } = await pair({ signInPolicy: { passkey: 'required' } })
    // A sign-in that asks for no link is refused as before.
    expect((await login()).status).toBe(403)
    const url = await link()
    expect(await page(url, owner).open()).toMatchObject({ step: 'set-up' })
    const key = await addPasskey()
    const { id: rootId } = (await (await receiver.$context).adapter.findOne<{ id: string }>({ model: 'user', where: [{ field: 'email', value: root }] }))!
    const strangers = await addPasskey(rootId)
    const mine = page(url)
    expect(await mine.open()).toMatchObject({ step: 'prove', codes: [], passkey: true })
    expect(await mine.code('123456')).toEqual({ status: 403, code: 'AUTHORIZE_NOT_PROVEN' })
    // Whoever has the link learns no credential of the account.
    expect(Object.keys(await mine.passkeyOptions()).sort()).toEqual(['challenge', 'rpId', 'timeout', 'userVerification'])
    // Holding the key is not enough: its authenticator must have checked who does.
    expect(await mine.passkey(key, false)).toMatchObject({ status: 401 })
    expect(await mine.passkey(strangers)).toEqual({ status: 403, code: 'AUTHORIZE_OTHER_PERSON' })
    expect(await mine.passkey(key)).toEqual({ authorized: true })
    expect(await connect()).toEqual({ status: 'signed-in' })
    expect((await check()).user.roles).toEqual(['editor'])
    await addPasskey()
    await (await receiver.$context).adapter.delete({ model: 'passkey', where: [{ field: 'credentialID', value: key.id }] })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toMatchObject({ status: 'authorize' })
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
    const { receiver, connect, check, root, page, link, owner, local, atApp, person, overlapping } = await pair({ organizations: {} })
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
    await setMemberRoles(receiver, { ...member, appRoles: ['editor', 'reader'] })
    expect(await page(await link(), owner).role('reader')).toEqual({ authorized: true })
    expect(await connect()).toEqual({ status: 'signed-in' })
    expect((await check()).user.roles).toEqual(['reader'])
    await removeMember(receiver, member)
    await addMember(receiver, { ...member, appRoles: ['editor', 'reader'] })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toMatchObject({ status: 'authorize' })
    // The membership itself carries it, however it is removed.
    expect(await page(await link(), owner).role('reader')).toEqual({ authorized: true })
    expect(await connect()).toEqual({ status: 'signed-in' })
    await sql`delete from member where user_id = ${person.id}`.execute(local.db)
    await addMember(receiver, { ...member, appRoles: ['editor', 'reader'] })
    await expect(check()).rejects.toMatchObject({ status: 401 })
    // Taking the role away ends it, also when authorized again as it goes and another change gives the role back.
    expect(await page(await link(), owner).role('reader')).toEqual({ authorized: true })
    expect(await connect()).toEqual({ status: 'signed-in' })
    await overlapping('member', 'app_roles', () => setMemberRoles(receiver, { ...member, appRoles: ['editor'] }), async () => expect(await page(await link(), owner).role('reader')).toEqual({ authorized: true }))
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toMatchObject({ status: 'authorize' })
    await removeMember(receiver, member)
    await expect(check()).rejects.toMatchObject({ status: 401 })

    // A session in another organization neither gets what was authorized for this one nor ends it.
    await addMember(receiver, { ...member, appRoles: ['editor', 'reader'] })
    expect(await page(await link(), owner).role('reader')).toEqual({ authorized: true })
    const { organization: second } = await createOrganization(receiver, { slug: 'two', name: 'Two', owner: root })
    await addMember(receiver, { organization: second.id, email, appRoles: ['editor', 'reader'] })
    await sql`update session set active_organization_id = ${second.id} where id in (select session_id from device_session)`.execute(local.db)
    await expect(check()).rejects.toMatchObject({ status: 401 })
    expect(await connect()).toEqual({ status: 'signed-in' })
    expect(await check()).toMatchObject({ organization: { id: organization.id }, user: { roles: ['reader'] } })

    expect((await atApp('/organization/leave', { organizationId: organization.id }, owner)).status).toBe(200)
    await addMember(receiver, { ...member, appRoles: ['editor', 'reader'] })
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
