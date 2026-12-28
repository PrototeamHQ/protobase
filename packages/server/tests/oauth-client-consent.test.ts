import { expect, it } from 'vitest'
import { cimdClientId, cimdDocument, redirectUri, resource } from './support/mcp-app'
import { issued, issuer, mcp, nothing, person } from './support/issuer-matrix'

it('binds Allow to the signed request and approving browser', async () => {
  const app = await issuer({ mcp: true })
  const { cookie } = app
  const client = await app.register()
  const otherSession = await app.signIn(person)
  const { location } = await app.authorize(cookie, client, { scope: 'mcp' })
  const signed = app.queryOf(location)
  expect(new URLSearchParams(signed).get('resource')).toBe(resource)
  expect(new URLSearchParams(signed).get('connection_session')).toBe('true')
  const refused = await app.answer(otherSession, signed)
  expect(await refused.clone().json()).not.toHaveProperty('consent_id')
  await nothing(refused)
  const denied = await app.answer(cookie, signed, false)
  const denial = await denied.json() as { url: string }
  expect(denial).not.toHaveProperty('consent_id')
  expect(new URL(denial.url).searchParams.get('error')).toBe('access_denied')
  await nothing(await app.request('/api/auth/oauth2/consent', { cookie, body: { accept: true, oauth_query: signed, scope: 'openid' } }))
  expect(await app.consents(person)).toEqual([])
})

it('requires a new Allow when a document changes while its permission screen is open', async () => {
  const app = await issuer()
  const { cookie } = app
  const approved = await app.authorize(cookie, cimdClientId, { resource })
  expect((await app.answer(cookie, app.queryOf(approved.location))).status).toBe(200)
  expect((await app.store.query('select device_name from session where device_name is not null')).rows).toEqual([{ device_name: cimdDocument.client_name }])
  const screen = await app.authorize(cookie, cimdClientId, { resource })
  const redirect_uris = [redirectUri, 'http://127.0.0.1:33418/another']
  const fetchClientMetadata = async () => Response.json({ ...cimdDocument, redirect_uris })
  const current = await app.restart({ mcp: { ...mcp, fetchClientMetadata } })
  const updated = await current.authorize(cookie, cimdClientId, { resource })
  const binding = (url: string) => new URLSearchParams(app.queryOf(url)).get('client_binding')
  expect(binding(updated.location)).not.toBe(binding(screen.location))
  const answer = await current.answer(cookie, app.queryOf(screen.location))
  expect(answer.status).toBe(200)
  expect(await answer.clone().json()).not.toHaveProperty('consent_id')
  const { url } = await answer.json() as { url: string }
  const next = await current.request(url, { cookie, headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html' } })
  const fresh = next.headers.get('location')!
  expect(fresh.startsWith('/-/connect?')).toBe(true)
  expect(binding(fresh)).toBe(binding(updated.location))
  expect(await current.consents(person)).toEqual([])
  expect((await app.store.query('select device_name from session where device_name is not null')).rows).toEqual([])
})

it('issues only access when the person approves MCP without offline access', async () => {
  const app = await issuer()
  const { location, verifier } = await app.authorize(app.cookie, cimdClientId, { resource })
  const allowed = await app.request('/api/auth/oauth2/consent', { cookie: app.cookie, body: { oauth_query: app.queryOf(location), accept: true, scope: 'mcp' } })
  expect(allowed.status, await allowed.clone().text()).toBe(200)
  const approval = await allowed.json() as { url: string }
  expect(approval).toEqual({ redirect: true, url: expect.any(String), consent_id: expect.any(String) })
  const { url } = approval
  expect([...new URL(url).searchParams.keys()].sort()).toEqual(['code', 'iss', 'state'])
  const code = new URL(url).searchParams.get('code')!
  const tokens = await issued(await app.exchange(cimdClientId, { code, verifier }))
  expect(tokens).toEqual({ token_type: 'Bearer', access_token: expect.any(String), scope: 'mcp', expires_in: 900, expires_at: expect.any(Number) })
})
