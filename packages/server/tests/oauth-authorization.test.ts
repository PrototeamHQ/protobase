import { expect, it } from 'vitest'
import { tokenExchangeGrant } from '../src/better-auth/openid-provider/openid-provider-options'
import { issuer, mcp, nothing, phone } from './support/issuer-matrix'
import { cimdClientId, cimdDocument, redirectUri, resource } from './support/mcp-app'
import { phoneCallback } from './support/openid-provider-app'

it('bounds self-registration, metadata refresh and authorization by the source', async () => {
  const app = await issuer()
  const { cookie, store } = app
  for (const [index, input] of [
    { scope: 'mcp openid' }, { scope: 'api' }, { grant_types: ['authorization_code', tokenExchangeGrant] },
    { grant_types: ['authorization_code', 'client_credentials'] }, { skip_consent: true },
    { clientDiscoveryId: 'operator' }, { metadata: { skipConsent: true } }, { claims: { id_token: { email: null } } },
    { redirect_uris: [phoneCallback] }, { redirect_uris: ['https://site.example.app/login'] },
  ].entries()) {
    const response = await app.request('/api/auth/oauth2/register', { from: null, headers: { 'x-forwarded-for': `192.0.2.${index + 1}` }, body: { redirect_uris: [redirectUri], token_endpoint_auth_method: 'none', ...input } })
    expect(response.status, await response.clone().text()).toBe(400)
  }
  expect((await store.query('select client_id from oauth_client')).rows).toEqual([])
  const dynamic = await app.register()
  const operator = await app.registerOperator()
  const rows = [
    { id: phone.clientId, redirect_uri: phoneCallback, external: false },
    { id: operator, redirect_uri: redirectUri, external: false },
    { id: dynamic, redirect_uri: redirectUri, external: true },
    { id: cimdClientId, redirect_uri: redirectUri, external: true },
  ]
  for (const { id, redirect_uri, external } of rows) {
    const invalid = external
      ? [{ scope: 'openid' }, { resource, scope: 'email' }, { resource, scope: 'profile' }, { resource, scope: 'mcp openid' }, { resource, claims: '{}' }, { scope: 'mcp' }]
      : [{ scope: 'mcp' }, { scope: 'openid', resource }, { scope: 'mcp', resource }]
    for (const params of invalid) await nothing((await app.authorize(cookie, id, { redirect_uri, ...params })).response)
  }
  const moved = redirectUri.replace('33418', '33419')
  const mismatch = await app.authorize(cookie, operator, { redirect_uri: moved, scope: 'openid' })
  expect(new URL(mismatch.location).searchParams.get('error')).toBe('invalid_redirect')
  const loopback = await app.authorize(cookie, dynamic, { redirect_uri: moved, resource, prompt: 'none' })
  expect(loopback.location.startsWith(moved)).toBe(true)
  expect(new URL(loopback.location).searchParams.get('error')).toBe('consent_required')
  const login = await app.authorize(undefined, phone.clientId, { redirect_uri: phoneCallback })
  const signed = app.queryOf(login.location)
  expect(new URLSearchParams(signed).has('resource')).toBe(false)
  for (const extra of [{ scope: 'mcp' }, { client_id: dynamic }, { resource }]) {
    await nothing(await app.request('/api/auth/oauth2/continue', { cookie, body: { postLogin: true, oauth_query: signed, ...extra } }))
  }
  const resumed = await app.resume(cookie, signed)
  expect(await resumed.clone().json()).not.toHaveProperty('consent_id')
  expect((await resumed.json() as { url: string }).url.startsWith(`${phoneCallback}?code=`)).toBe(true)
  await nothing(await app.answer(cookie, signed))
  const pending = await app.connect(cookie, cimdClientId, { resource })
  for (const metadata of [{ scope: 'openid' }, { grant_types: ['authorization_code', tokenExchangeGrant] }, { redirect_uris: [phoneCallback] }]) {
    const changed = await app.restart({ mcp: { ...mcp, fetchClientMetadata: async () => Response.json({ ...cimdDocument, ...metadata }) } })
    await nothing(await changed.exchange(cimdClientId, pending))
  }
  // A code left unredeemed grants no more time than its own lifetime.
  const devices = await store.query('select expires_at from session where device_name = $1', [cimdDocument.client_name])
  expect(devices.rows).toEqual([{ expires_at: new Date(Date.now() + 600_000) }])
  await store.query('update session set expires_at = $1 where device_name = $2', [new Date(0), cimdDocument.client_name])
  await nothing(await app.exchange(cimdClientId, pending))
  expect((await store.query('select id from oauth_refresh_token')).rows).toEqual([])
})
