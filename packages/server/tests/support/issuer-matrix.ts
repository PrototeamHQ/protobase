import { createLocalJWKSet, decodeJwt, jwtVerify, type JSONWebKeySet } from 'jose'
import { expect } from 'vitest'
import { openSnapshotDb } from '../../../../test-support/sql-snapshot'
import { tokenExchangeGrant } from '../../src/better-auth/openid-provider/openid-provider-options'
import { accessTokenType, idTokenType } from '../../src/better-auth/openid-provider/token-exchange'
import { verifySignInToken } from '../../src/better-auth/sign-in-token'
import { createUser } from '../../src/better-auth/users'
import { cimdClientId, fetchClientMetadata, origin, password, redirectUri, resource, serveMcp, type ServeMcpOptions, type Tokens } from './mcp-app'
import { phoneCallback } from './openid-provider-app'

export const alternate = 'https://tools.example.org/mcp'
export const phone = { name: 'Native', clientId: 'native', type: 'public' as const, redirectUris: [phoneCallback], exchange: true }
export const openIdProvider = { clients: [phone], audiences: ['https://*.example.app'], subject: 'grant' as const }
export const mcp = { fetchClientMetadata, additionalUrls: [alternate] }
export const person = 'ana@example.com'
export const signIn = 'openid email profile offline_access'
const tools = 'mcp offline_access'
const target = 'https://site.example.app'

export const exchange = (clientId: string, token: string, audience = target) => ({
  client_id: clientId, grant_type: tokenExchangeGrant, subject_token: token, subject_token_type: accessTokenType, requested_token_type: idTokenType, audience,
})

export const issuer = async (options?: ServeMcpOptions['auth']) => {
  const store = await openSnapshotDb('auth')
  const restart = (changes?: ServeMcpOptions['auth']) => serveMcp(undefined, { db: store.db, auth: { openIdProvider, mcp, ...options, ...changes }, existing: store, resources: [] })
  const app = await restart()
  await createUser(app.auth, { email: person, password })
  const cookie = await app.signIn(person)
  const registerOperator = async (canExchange = true) => {
    const response = await app.request('/api/auth/openid-provider/clients', {
      cookie, body: { name: phone.name, type: 'public', redirectUris: [redirectUri], exchange: canExchange },
    })
    expect(response.status, await response.clone().text()).toBe(200)
    return (await response.json() as { clientId: string }).clientId
  }
  return { ...app, store, cookie, restart, registerOperator }
}

export const issued = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBe(200)
  return await response.json() as Tokens & { id_token?: string }
}

export const nothing = async (response: Response) => {
  const body = await response.json() as Record<string, unknown>
  expect(response.status, JSON.stringify(body)).toBe(400)
  expect(body.error).toEqual(expect.any(String))
  expect(Object.keys(body).filter((key) => key.endsWith('_token') || key === 'code')).toEqual([])
}

const clients = {
  declared: { scope: signIn, address: undefined, redirect: phoneCallback, result: 'identity', exchange: true },
  operator: { scope: signIn, address: undefined, redirect: redirectUri, result: 'identity', exchange: true },
  dynamic: { scope: tools, address: resource, redirect: redirectUri, result: 'access', exchange: false },
  document: { scope: tools, address: alternate, redirect: redirectUri, result: 'access', exchange: false },
} as const

// Every row is run against each registration. Refusals use a fresh, otherwise valid code or a
// live refresh token. Retrying the first rotation exercises the provider's cached response too.
export const checkGrants = async (kind: keyof typeof clients) => {
  const app = await issuer()
  const { cookie, store } = app
  const { scope, address, redirect, result, exchange: exchanges } = clients[kind]
  const dynamic = await app.register({ client_name: phone.name, client_id: phone.clientId })
  expect(dynamic).not.toBe(phone.clientId)
  const id = kind === 'operator' ? await app.registerOperator() : { declared: phone.clientId, dynamic, document: cimdClientId }[kind]
  const other = address === resource ? alternate : resource
  const wrong = address ? 'openid email profile' : 'mcp'
  const code = async () => {
    const params = { scope, resource: address, redirect_uri: redirect }
    if (address) return app.connect(cookie, id, params)
    const { response, location, verifier } = await app.authorize(cookie, id, params)
    expect(response.status, await response.clone().text()).toBe(302)
    expect(location.startsWith(redirect)).toBe(true)
    return { code: new URL(location).searchParams.get('code')!, verifier }
  }
  const redeem = async (extra: Record<string, string>) => app.exchange(id, await code(), {}, { redirect_uri: redirect, ...extra })
  // Every new Allow replaces the previous connection. Exercise the refused codes before
  // obtaining the live grant whose refresh, exchange and retry the remaining rows check.
  await nothing(await redeem({ scope: wrong }))
  await nothing(await redeem({ resource: other }))
  const first = await issued(await redeem(address ? { resource: address, scope } : { scope }))
  const keys = createLocalJWKSet(await (await app.request('/api/auth/jwks')).json() as JSONWebKeySet)
  const verify = (token: string, audience: string) => jwtVerify(token, keys, { issuer: origin, audience })
  const request = (token: string) => new Request(address ?? resource, { headers: { authorization: `Bearer ${token}` } })
  const renew = (extra: Record<string, string>) => app.refresh(id, first.refresh_token!, {}, extra)
  const proof = (extra: Record<string, string>) => app.token({ ...exchange(id, first.access_token), ...extra })

  const rows = [
    { grant: 'refresh', extra: { scope: wrong }, gives: 'nothing' },
    { grant: 'refresh', extra: { resource: other }, gives: 'nothing' },
    { grant: 'exchange', extra: { resource }, gives: 'nothing' },
    { grant: 'exchange', extra: { scope: 'openid' }, gives: 'nothing' },
    { grant: 'exchange', extra: { audience: dynamic }, gives: 'nothing' },
    { grant: 'exchange', extra: { audience: cimdClientId }, gives: 'nothing' },
    { grant: 'exchange', extra: {}, gives: exchanges ? 'proof' : 'nothing' },
    { grant: 'refresh', extra: {}, gives: result },
    { grant: 'retry', extra: { scope: wrong }, gives: 'nothing' },
    { grant: 'retry', extra: { resource: other }, gives: 'nothing' },
    { grant: 'retry', extra: {}, gives: address ? 'repeat' : 'nothing' },
  ] as const

  const check = async (tokens: typeof first) => {
    expect(tokens).toEqual({
      token_type: 'Bearer', access_token: expect.any(String), scope, expires_in: 900, expires_at: expect.any(Number),
      refresh_token: expect.any(String), ...(result === 'identity' && { id_token: expect.any(String) }),
    })
    if (address) {
      const { payload, protectedHeader } = await verify(tokens.access_token, address)
      expect(protectedHeader.typ).toBe('at+jwt')
      expect(payload).toEqual({
        iss: origin, aud: address, client_id: id, azp: id, scope, standing: 'grant', consent_id: expect.any(String),
        sub: expect.any(String), sid: expect.any(String), role: 'admin', jti: expect.any(String), iat: expect.any(Number), exp: expect.any(Number),
      })
      expect(await verifySignInToken(tokens.access_token, { jwks: keys, issuer: origin, audience: address }, address)).toBeUndefined()
      expect(await app.authenticate.forScope('mcp', address)(request(tokens.access_token))).toMatchObject({ client: { id } })
      await expect(app.authenticate(request(tokens.access_token))).rejects.toMatchObject({ status: 403, slug: 'insufficient-scope' })
      await expect(app.authenticate.forScope('mcp', other)(request(tokens.access_token))).rejects.toMatchObject({ status: 401 })
    } else {
      expect((await verify(tokens.id_token!, id)).payload).toMatchObject({ aud: id, email: person, email_verified: true })
      expect(tokens.access_token.split('.')).toHaveLength(1)
      for (const token of [tokens.access_token, tokens.id_token!]) await expect(app.authenticate.forScope('mcp', resource)(request(token))).rejects.toMatchObject({ status: 401 })
    }
  }
  await check(first)
  let rotated: typeof first | undefined
  for (const { grant, extra, gives } of rows) {
    const response = await ({ refresh: renew, retry: renew, exchange: proof })[grant](extra)
    if (gives === 'nothing') await nothing(response)
    else if (gives === 'proof') {
      const proof = await issued(response)
      expect(proof).toEqual({ token_type: 'N_A', access_token: expect.any(String), issued_token_type: idTokenType, expires_in: 300 })
      expect((await verify(proof.access_token, target)).payload).toMatchObject({ email: person, sub: decodeJwt(first.id_token!).sub })
    } else if (gives === 'repeat') expect(await issued(response)).toEqual(rotated)
    else {
      rotated = await issued(response)
      expect(rotated.refresh_token).not.toBe(first.refresh_token)
      await check(rotated)
    }
  }
  await nothing(await app.token({ client_id: id, grant_type: 'client_credentials', scope, ...(address && { resource: address }) }))
  const links = await store.query('select resource_id from oauth_client_resource where client_id = $1 order by resource_id', [id])
  expect(links.rows).toEqual(address ? [resource, alternate].map((resource_id) => ({ resource_id })) : [])
  if (address) expect((await store.query('select id from oauth_access_token where client_id = $1', [id])).rows).toEqual([])
}

export const checkChange = async (change: 'changed kind' | 'declaration removed' | 'declared and registered') => {
  const before = await issuer()
  const { cookie, restart, store } = before
  const external = change === 'changed kind'
  const id = external ? await before.register() : change === 'declaration removed' ? phone.clientId : await before.registerOperator()
  const redirect = id === phone.clientId ? phoneCallback : redirectUri
  const params = external ? { resource, scope: 'mcp' } : { scope: signIn, redirect_uri: redirect }
  const code = async () => {
    if (external) return before.connect(cookie, id, params)
    const { verifier, location } = await before.authorize(cookie, id, params)
    expect(location.startsWith(redirect)).toBe(true)
    return { verifier, code: new URL(location).searchParams.get('code')! }
  }
  const first = await issued(await before.exchange(id, await code(), {}, { redirect_uri: redirect }))
  // Keep both a pending code and a live refresh under test through the registration change.
  const pending = external ? await before.connect(cookie, id, { ...params, resource: alternate }) : await code()
  const rotated = await issued(await before.refresh(id, first.refresh_token!))
  if (external) {
    await store.query("update oauth_client set client_discovery_id = 'operator', scopes = $2::jsonb, grant_types = $3::jsonb where client_id = $1", [
      id, JSON.stringify(signIn.split(' ')), JSON.stringify(['authorization_code', 'refresh_token', tokenExchangeGrant]),
    ])
  }
  const clients = external ? [phone] : change === 'declaration removed' ? [] : [{ ...phone, clientId: id }]
  const caller = await before.registerOperator()
  const after = await restart({ openIdProvider: { ...openIdProvider, clients } })
  await nothing(await after.exchange(id, pending, {}, { redirect_uri: redirect }))
  for (const refresh of [first.refresh_token!, rotated.refresh_token!]) await nothing(await after.refresh(id, refresh))
  await nothing(await after.token(exchange(id, rotated.access_token)))
  if (external) {
    const request = new Request(resource, { headers: { authorization: `Bearer ${rotated.access_token}` } })
    await expect(after.authenticate.forScope('mcp', resource)(request)).rejects.toMatchObject({ status: 401 })
  } else {
    const { location } = await after.authorize(cookie, id, params)
    expect(new URL(location).searchParams.get('error')).toBe('invalid_client')
    const own = await issued(await after.exchange(caller, await after.connect(cookie, caller, { scope: signIn })))
    await nothing(await after.token(exchange(caller, own.access_token, id)))
  }
}
