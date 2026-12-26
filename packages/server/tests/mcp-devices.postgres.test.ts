import { defineRoles, f, resource } from '@protobase/schema'
import { decodeJwt, decodeProtectedHeader } from 'jose'
import { sql } from 'kysely'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'
import { defineTool } from '../src/assistant/tools'
import { betterAuthAuthenticator } from '../src/better-auth/authenticator'
import { buildAuth, type CreateAuthOptions } from '../src/better-auth/create-auth'
import type { DeviceRequest } from '../src/better-auth/mcp-device/proof'
import { mcpDeviceRevision } from '../src/better-auth/mcp-device/security-revision'
import { issueMcpDeviceProof, type DeviceConnection } from '../src/better-auth/openid-provider/device-proof'
import { sessionSid } from '../src/better-auth/openid-provider/session-ids'
import { issueToken } from '../src/better-auth/tokens'
import { createUser } from '../src/better-auth/users'
import { createAdmin } from '../src/create-admin'
import { cookieOf, password, secret } from './support/mcp-app'
import { authenticatorCode } from './support/vault-app'

const ready = await postgresTemplateReady('auth')
const issuer = 'https://identity.example.com'
const origin = 'https://app.example.com'
const target = { workspace: 'main', endpoint: origin + '/api/mcp/device' }
const email = 'reader@example.com'
const provider = 'central'
const enroll = { provider, operation: 'enroll' } as const
const list = { provider, operation: 'list' } as const
const read = { provider, operation: 'call', tool: 'list_resources', arguments: {} } as const

afterEach(() => vi.unstubAllGlobals())

// Both servers use the real plugins, signing keys and Postgres connections. Route discovery, keys and logout
// directly between their fetch handlers, so this never contacts an external identity service.
const apps = async (options: Partial<CreateAuthOptions> = {}, writes = false) => {
  const parent = await openPostgresDatabase('auth')
  const store = await openPostgresDatabase('auth')
  const common = { secret, mailer: false, operator: false, signInPerMinute: 100 } as const
  const identity = await buildAuth({ ...common, database: { dialect: parent.dialect, type: 'postgres' }, baseURL: issuer, openIdProvider: { audiences: [origin], subject: 'grant' } })
  const id = createAdmin({ db: parent.db, auth: identity, authenticate: betterAuthAuthenticator({ auth: identity }), resources: [] })
  const user = await createUser(identity, { email, password })
  const login = (url: string) => new Request(url + '/api/auth/sign-in/email', { method: 'POST', headers: { 'content-type': 'application/json', origin: url }, body: JSON.stringify({ email, password }) })
  const cookie = cookieOf(await id.request(login(issuer)))
  const signedIn = await identity.api.getSession({ headers: new Headers({ cookie }) })
  const sessionId = signedIn!.session.id
  const connection: DeviceConnection = { userId: user.id, sessionId, securityRevision: await mcpDeviceRevision(identity, user.id), email, connectionId: 'original-connection', clientId: 'client', expiresAt: new Date(Date.now() + 3600000), deviceName: 'Reader' }
  const sign = (input: DeviceRequest, changes: Partial<DeviceConnection> = {}) => issueMcpDeviceProof(identity, { ...connection, ...changes }, target, input)
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init)
    if (new URL(req.url).origin === issuer) return id.request(req)
    if (new URL(req.url).origin === origin) return app.request(req)
    throw new Error('Unexpected origin')
  })
  const auth = await buildAuth({
    ...common, database: { dialect: store.dialect, type: 'postgres' }, baseURL: origin, roles: ['admin', 'reader'],
    signInProviders: [{ provider, issuer, tokenSignIn: true, devices: true }],
    mcp: { devices: { workspace: target.workspace, providers: [provider] } }, ...options,
  })
  await createUser(auth, { email: 'admin@example.com', password })
  const local = await createUser(auth, { email, password, role: 'reader' })
  const changed = vi.fn()
  const change = defineTool({
    name: 'change', description: 'Requires approval.', parameters: { type: 'object', properties: {} },
    run: async (_, ctx) => {
      if (await ctx.approve({ title: 'Change?', code: 'change', approveLabel: 'Allow' }) === 'approved') changed()
      return 'finished'
    },
  })
  const authenticate = betterAuthAuthenticator({ auth })
  const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id)
  const hidden = resource('hidden').table('hidden').fields({ id: f.integer().readOnly() }).primaryKey((r) => r.id)
  const roles = defineRoles<'notes' | 'hidden'>({ admin: ['hidden.read'], reader: ['notes.read', 'notes.create'] })
  await store.exec("create table notes (id serial primary key, title text not null); insert into notes(title) values ('Readable'); create table hidden(id integer primary key)")
  const app = createAdmin({ db: store.db, auth, authenticate, resources: [notes, hidden], options: { roles, mcp: { writes, tools: [change] } } })
  const post = (body: unknown, token: string, url = target.endpoint, host = new URL(url).host) => app.request(url, {
    method: 'POST', headers: { host, authorization: 'Device ' + token, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  const send = async (body: DeviceRequest, changes?: Partial<DeviceConnection>) => post(body, await sign(body, changes))
  const request = (path: string, cookie: string, body?: unknown, challenge?: string) => app.request(origin + '/api/auth' + path, {
    method: body ? 'POST' : 'GET', headers: { origin, cookie, 'content-type': 'application/json', ...(challenge && { 'x-mcp-device-challenge': challenge }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  })
  const browser = async () => cookieOf(await app.request(login(origin)))
  const links = async (cookie: string) => (await (await request('/account/device-links', cookie)).json()).links as { id: string; challenge?: string; sessions: string[] }[]
  const setup = async (cookie: string) => {
    const { totpURI } = await (await request('/two-factor/enable', cookie, { password })).json()
    const factor = { code: authenticatorCode(totpURI) }
    const enabled = await request('/two-factor/verify-totp', cookie, factor)
    expect(enabled.status).toBe(200)
    return { signed: cookieOf(enabled), factor }
  }
  return { store, parent, auth, identity, connection, local, authenticate, app, id, sign, send, post, request, browser, links, setup, changed }
}

describe.skipIf(!ready)('a provider and an app on separate databases', () => {
  it('finishes setup and confirms this device locally, then lists and runs read-only tools without a session', async () => {
    const { store, send, browser, request, links, setup, changed } = await apps({ signInPolicy: { twoFactor: 'required' } })
    const pending = await send(enroll)
    expect(pending.status, await pending.clone().text()).toBe(202)
    expect(pending.headers.getSetCookie()).toEqual([])
    const { challenge, url } = await pending.json()
    expect(url).toBe(origin + '/-/account/devices')
    expect((await sql`select id from session`.execute(store.db)).rows).toEqual([])
    expect((await send(read)).status).toBe(202)
    const complete = { provider, operation: 'complete', challenge } as const
    expect((await send(complete)).status).toBe(403)
    const { signed, factor } = await setup(await browser())
    expect(await links(signed)).toMatchObject([{ device: 'Reader', challenge, mcp: true, sessions: [] }])
    expect((await send(complete)).status).toBe(403)
    const answer = await request('/two-factor/verify-totp', signed, factor, challenge)
    expect(answer.status, await answer.clone().text()).toBe(200)
    expect((await send({ ...complete, challenge: crypto.randomUUID() })).status).toBe(403)
    const active = await send(complete)
    expect(active.status, await active.clone().text()).toBe(200)
    const result = await active.json()
    expect(result.tools).toContain('list_resources')
    expect(result.tools).not.toContain('create_record')
    expect((await send(complete)).status).toBe(403)
    const call = await send(read)
    expect(call.status).toBe(200)
    expect(call.headers.getSetCookie()).toEqual([])
    const output = await call.text()
    expect(output).toContain('"result"')
    expect(output).toContain('notes')
    expect(output).not.toContain('hidden')
    const records = await send({ ...read, tool: 'list_records', arguments: { resource: 'notes' } })
    expect(await records.text()).toContain('Readable')
    const denied = await send({ ...read, tool: 'list_records', arguments: { resource: 'hidden' } })
    const event = (await denied.text()).split('data: ')[1]!
    expect(JSON.parse(JSON.parse(event).result.content[0].text)).toEqual({ error: 'not-found', message: 'There is no resource "hidden"' })
    expect(output).not.toContain('"isError":true')
    expect(await (await send({ ...read, tool: 'change' })).text()).toContain('cannot ask you to approve')
    expect(changed).not.toHaveBeenCalled()
  })

  it('refuses a built-in write that needs approval and reads changes of platform policy immediately', async () => {
    const { send, store } = await apps({}, true)
    expect((await (await send(enroll)).json()).tools).toContain('create_record')
    const create = { ...read, tool: 'create_record', arguments: { resource: 'notes', data: { title: 'Unconfirmed' } } }
    expect(await (await send(create)).text()).toContain('cannot ask you to approve')
    expect((await sql`select title from notes`.execute(store.db)).rows).toEqual([{ title: 'Readable' }])
    await store.exec(`insert into sign_in_policy(id, password, email_code, passkey, two_factor, staff_access, platform_sign_in, created_at)
      values ('policy', 'allowed', 'allowed', 'allowed', 'allowed', 'allowed', 'forbidden', now())`)
    expect((await send(list)).status).toBe(403)
    expect((await send(read)).status).toBe(403)
  })

  it('leaves devices off for an ordinary MCP endpoint, even with a device provider', async () => {
    const { send, store } = await apps({ mcp: true })
    // With no device route this reaches the API's normal authentication middleware.
    expect((await send(enroll)).status).toBe(401)
    expect((await sql`select id from mcp_device`.execute(store.db)).rows).toEqual([])
  })

  it('admits a proof once across racing requests, and pins its arguments, endpoint and connection', async () => {
    const { send, post, sign, connection } = await apps()
    expect((await send(read)).status).toBe(401)
    const proof = await sign(enroll)
    expect(decodeProtectedHeader(proof).typ).toBe('protobase-mcp-device+jwt')
    const claims = decodeJwt(proof)
    expect(claims.exp! - claims.iat!).toBe(60)
    expect(claims.sid).toBe(await sessionSid(origin, connection.sessionId))
    expect(claims.sub).not.toBe(connection.userId)
    const behindProxy = target.endpoint.replace('https:', 'http:')
    expect((await post(enroll, proof, behindProxy, 'app.example.com:8443')).status).toBe(401)
    expect((await post(enroll, proof, behindProxy.replace('app.', 'other.'))).status).toBe(401)
    expect((await post(enroll, proof, behindProxy, 'app.example.com')).status).toBe(200)
    const token = await sign(read)
    expect(decodeJwt(token)).not.toHaveProperty('email')
    expect(decodeJwt(token).tool).toBe(read.tool)
    expect((await post({ ...read, arguments: { page: 2 } }, token)).status).toBe(401)
    expect((await post(read, token, target.endpoint + '?x')).status).toBe(401)
    expect((await post(list, token)).status).toBe(401)
    const results = await Promise.all([post(read, token), post(read, token)])
    expect(results.map(({ status }) => status).sort()).toEqual([200, 401])
    expect((await send(read, { connectionId: 'a-different-connection' })).status).toBe(401)
  })

  it('orders activation against sign-out, then refuses both calls and a fresh enrollment for that subject', async () => {
    const { browser, links, send, setup, request, store } = await apps()
    const { signed, factor } = await setup(await browser())
    const { challenge } = await (await send(enroll)).json()
    expect((await request('/two-factor/verify-totp', signed, factor, challenge)).status).toBe(200)
    const [link] = await links(signed)
    const [complete, removed] = await Promise.all([
      send({ provider, operation: 'complete', challenge }),
      request('/account/device-links/sign-out', signed, { id: link!.id }),
    ])
    expect(removed.status).toBe(200)
    expect([200, 403]).toContain(complete.status)
    expect(await links(signed)).toEqual([])
    expect((await send(read)).status).toBe(403)
    expect((await send(enroll)).status).toBe(403)
    expect((await sql`select account_id from mcp_device`.execute(store.db)).rows).toEqual([{ account_id: null }])
    expect((await send(enroll, { connectionId: 'new-connection' })).status).toBe(202)
  })

  it('ends access on a ban, address or credential change, even after restoration', async () => {
    const { store, send, auth, local } = await apps()
    for (const [field, changed, restored] of [
      ['banned', 'true', 'false'], ['email', "'new@example.com'", "'reader@example.com'"], ['email_verified', 'false', 'true'],
    ]) {
      const connection = { connectionId: field }
      expect((await send(enroll, connection)).status).toBe(200)
      expect((await send(read, connection)).status).toBe(200)
      await store.exec(`update "user" set ${field} = ${changed} where id = '${local.id}'`)
      expect((await send(read, connection)).ok).toBe(false)
      await store.exec(`update "user" set ${field} = ${restored} where id = '${local.id}'`)
      expect((await send(list, connection)).status).toBe(403)
      expect((await send(enroll, connection)).status).toBe(403)
    }
    expect((await send(enroll)).status).toBe(200)
    await store.exec("update account set password = 'changed' where user_id in (select id from \"user\" where email = 'reader@example.com') and password is not null")
    expect((await send(read)).status).toBe(403)
    await store.exec(`delete from "user" where email = 'reader@example.com'`)
    expect((await send(enroll)).status).toBe(401)
    await createUser(auth, { email, password, role: 'reader' })
    expect((await send(enroll)).status).toBe(403)
    expect((await send(read)).status).toBe(401)
    expect((await send(enroll, { connectionId: 'after-deletion' })).status).toBe(200)
  })

  it('refuses to sign again after a provider address change and restoration, even if the session survived', async () => {
    const { parent, send, sign } = await apps()
    expect((await send(enroll)).status).toBe(200)
    await parent.exec(`update "user" set email = 'different@example.com'`)
    await expect(sign(list)).rejects.toThrow('no longer stands')
    await parent.exec(`update "user" set email = 'reader@example.com'`)
    await expect(sign(list)).rejects.toThrow('revoked')
  })

  it('suspends an active device when a second step becomes necessary and checks the challenge deadline', async () => {
    const { store, setup, browser, send, request } = await apps()
    expect((await send(enroll)).status).toBe(200)
    const { signed, factor } = await setup(await browser())
    const suspended = await send(read)
    expect(suspended.status).toBe(202)
    const { challenge } = await suspended.json()
    await store.exec('update mcp_device set challenge_expires_at = now()')
    expect((await request('/two-factor/verify-totp', signed, factor, challenge)).status).toBe(403)
    expect((await send({ provider, operation: 'complete', challenge })).status).toBe(403)
    const retry = await send(read)
    expect(retry.status).toBe(202)
    const { challenge: renewed } = await retry.json()
    expect(renewed).not.toBe(challenge)
    expect((await request('/two-factor/verify-totp', signed, factor, renewed)).status).toBe(200)
    expect((await send({ provider, operation: 'complete', challenge })).status).toBe(403)
    expect((await send({ provider, operation: 'complete', challenge: renewed })).status).toBe(200)
  })

  it('requires a new second step on a role change even if the previous role is restored', async () => {
    const { store, setup, browser, send, request } = await apps()
    const { signed, factor } = await setup(await browser())
    const { challenge: original } = await (await send(enroll)).json()
    expect((await request('/two-factor/verify-totp', signed, factor, original)).status).toBe(200)
    expect((await send({ provider, operation: 'complete', challenge: original })).status).toBe(200)
    await store.exec(`update "user" set role = 'admin' where email = 'reader@example.com'`)
    await store.exec(`update "user" set role = 'reader' where email = 'reader@example.com'`)
    const changed = await send(read)
    expect(changed.status).toBe(202)
    const { challenge: next } = await changed.json()
    expect(next).not.toBe(original)
    expect((await send({ provider, operation: 'complete', challenge: next })).status).toBe(403)
    expect((await request('/two-factor/verify-totp', signed, factor, next)).status).toBe(200)
    expect((await send({ provider, operation: 'complete', challenge: next })).status).toBe(200)
  })

  it('renews an expired enrollment and can finish without a second step once the app no longer requires setup', async () => {
    const { store, send } = await apps({ signInPolicy: { twoFactor: 'required' } })
    const { challenge } = await (await send(enroll)).json()
    await store.exec('update mcp_device set challenge_expires_at = now()')
    const retry = await send(list)
    expect(retry.status).toBe(202)
    const { challenge: next } = await retry.json()
    expect(next).not.toBe(challenge)
    const complete = { provider, operation: 'complete', challenge: next } as const
    expect((await send(complete)).status).toBe(403)
    await store.exec(`insert into sign_in_policy(id, password, email_code, passkey, two_factor, staff_access, platform_sign_in, created_at)
      values ('policy', 'allowed', 'allowed', 'allowed', 'allowed', 'allowed', 'allowed', now())`)
    expect((await send({ ...complete, challenge })).status).toBe(403)
    expect((await send(complete)).status).toBe(200)
    expect((await send(read)).status).toBe(200)
  })

  it('respects the phone policy that forbids platform sign-in when passkeys are required', async () => {
    const { store, send } = await apps({ signInPolicy: { passkey: 'required' } })
    expect((await send(enroll)).status).toBe(403)
    expect((await sql`select id from mcp_device`.execute(store.db)).rows).toEqual([])
  })

  it('uses the single new role on a change and removes the old access immediately', async () => {
    const { store, send } = await apps()
    expect((await send(enroll)).status).toBe(200)
    expect(await (await send(read)).text()).not.toContain('hidden')
    await store.exec(`update "user" set role = 'admin' where email = 'reader@example.com'`)
    const broader = await (await send(read)).text()
    expect(broader).toContain('hidden')
    expect(broader).not.toContain('notes')
    await store.exec(`update "user" set role = 'reader' where email = 'reader@example.com'`)
    const result = await send(read)
    expect(result.status).toBe(200)
    expect(await result.text()).not.toContain('hidden')
    expect((await sql`select access->>'role' as role from mcp_device`.execute(store.db)).rows).toEqual([{ role: 'reader' }])
  })

  it('drops membership authority until the user is invited back', async () => {
    const { store, send } = await apps({ organizations: {}, roles: { reader: 'Reader' } })
    const organization = 'default'
    await store.exec(`update "user" set role = 'user' where email = 'reader@example.com'`)
    const invite = () => store.exec(`insert into member(id, user_id, organization_id, role, created_at, app_roles)
      select 'member', id, 'default', 'member', now(), '["reader"]' from "user" where email = 'reader@example.com'`)
    await invite()
    const active = await send({ ...enroll, organization })
    expect(active.status, await active.clone().text()).toBe(200)
    expect((await send({ ...read, organization })).status).toBe(200)
    expect((await send({ ...read, organization: 'other' })).status).toBe(403)
    await store.exec("delete from member where id = 'member'")
    expect((await send({ ...read, organization })).status).toBe(403)
    await invite()
    expect((await send({ ...list, organization })).status).toBe(200)
    expect((await send({ ...read, organization })).status).toBe(200)
  })

  it('checks both deadlines and ends outstanding proofs and links on back-channel logout', async () => {
    const { store, identity, parent, connection, sign, send, post, browser, links } = await apps()
    const cookie = await browser()
    await expect(sign(enroll, { expiresAt: new Date(0) })).rejects.toThrow('expired')
    await expect(sign(enroll, { userId: 'different' })).rejects.toThrow('no longer stands')
    expect((await send(enroll, { connectionId: 'old' })).status).toBe(200)
    await store.exec('update mcp_device set expires_at = now()')
    expect((await send(read, { connectionId: 'old' })).status).toBe(403)
    expect((await send(enroll)).status).toBe(200)
    const token = await sign(read)
    const delivery = { audience: origin, sub: decodeJwt(token).sub!, sid: await sessionSid(origin, connection.sessionId) }
    await parent.exec('delete from session')
    await expect(sign(read)).rejects.toThrow('no longer stands')
    await identity.backchannelLogoutJobs[0]!.options.run(delivery, { signal: new AbortController().signal } as never)
    expect((await post(read, token)).status).toBe(401)
    expect(await links(cookie)).toEqual([])
  })

  it('keeps the original phone sign-in outcomes for missing, unverified, linked and banned users', async () => {
    const { identity, request, store, send } = await apps()
    const phone = async (sub: string, address = email) => {
      const iat = Math.floor(Date.now() / 1000)
      const payload = { aud: origin, iat, exp: iat + 60, email: address, email_verified: true, sub, jti: crypto.randomUUID() }
      const { token } = await identity.api.signJWT({ body: { payload } })
      return request('/sign-in/social', '', { provider, idToken: { token } })
    }
    const missing = await phone('unknown', 'absent@example.com')
    expect(missing.status).toBe(401)
    expect(await missing.json()).toMatchObject({ code: 'OAUTH_LINK_ERROR', message: 'signup disabled' })
    expect((await phone('known')).status).toBe(200)
    await store.exec(`update "user" set email_verified = false where email = 'reader@example.com'`)
    const unverified = await phone('new')
    expect(unverified.status).toBe(401)
    expect(await unverified.json()).toMatchObject({ code: 'OAUTH_LINK_ERROR', message: 'account not linked' })
    expect((await send(enroll)).status).toBe(401)
    expect((await phone('known')).status).toBe(200)
    await store.exec(`update "user" set banned = true where email = 'reader@example.com'`)
    const banned = await phone('known')
    expect(banned.status).toBe(403)
    expect(await banned.json()).toMatchObject({ code: 'BANNED_USER' })
  })

  it('keeps real phone, browser, host and device credentials on their own paths', async () => {
    const { auth, identity, browser, authenticate, request, sign, post, app, id } = await apps()
    const cookie = await browser()
    const { token: browserToken } = await (await request('/token', cookie)).json()
    const { token: host } = await issueToken(auth, { email })
    const iat = Math.floor(Date.now() / 1000)
    const { token: phone } = await identity.api.signJWT({ body: { payload: { aud: origin, iat, exp: iat + 60, email, email_verified: true, sub: 'phone', jti: crypto.randomUUID() } } })
    const device = await sign(enroll)
    const bearer = (token: string) => new Request(origin + '/api/mcp', { headers: { authorization: 'Bearer ' + token } })
    const mcp = authenticate.forAudience(origin + '/api/mcp')
    for (const token of [browserToken, host, phone]) expect((await post(enroll, token)).status).toBe(401)
    for (const token of [browserToken, host, device]) {
      const payload = { provider, idToken: { token } }
      expect((await request('/sign-in/social', '', payload)).status).toBe(401)
      expect((await request('/link-social', cookie, payload)).ok).toBe(false)
    }
    for (const token of [device, phone]) {
      await expect(authenticate(bearer(token))).rejects.toMatchObject({ status: 401 })
      await expect(mcp(bearer(token))).rejects.toMatchObject({ status: 401 })
    }
    expect((await app.request(origin + '/api/auth/token', { headers: { authorization: 'Bearer ' + device } })).status).toBe(401)
    const exchange = await id.request(issuer + '/api/auth/oauth2/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        subject_token: device,
        subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
        requested_token_type: 'urn:ietf:params:oauth:token-type:id_token',
        audience: origin,
      }),
    })
    expect(exchange.status).toBe(400)
    expect((await request('/sign-in/social', '', { provider, idToken: { token: phone } })).status).toBe(200)
    expect((await authenticate(bearer(browserToken))).user.email).toBe(email)
    expect((await mcp(bearer(host))).user.email).toBe(email)
    expect((await post(enroll, device)).status).toBe(200)
  })
})
