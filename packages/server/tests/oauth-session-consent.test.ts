import { decodeJwt } from 'jose'
import { expect, it } from 'vitest'
import { issued, issuer, nothing, person } from './support/issuer-matrix'
import { resource } from './support/mcp-app'

it('binds Allow, code, refresh, retry and access to the same live connection', async () => {
  const app = await issuer({ mcp: true })
  const { cookie, store } = app
  const client = await app.register()
  const otherSession = await app.signIn(person)
  const { location } = await app.authorize(cookie, client, { scope: 'mcp' })
  const signed = app.queryOf(location)
  expect(new URLSearchParams(signed).get('resource')).toBe(resource)
  expect(new URLSearchParams(signed).get('session_bound')).toBe('true')
  await nothing(await app.answer(otherSession, signed))
  await nothing(await app.request('/api/auth/oauth2/consent', { cookie, body: { accept: true, oauth_query: signed, scope: 'openid' } }))
  expect(await app.consents(person)).toEqual([])

  const connect = async () => issued(await app.exchange(client, await app.connect(cookie, client)))
  const first = await connect()
  const call = (token: string) => app.authenticate.forScope('mcp', resource)(new Request(resource, { headers: { authorization: `Bearer ${token}` } }))
  expect(await call(first.access_token)).toMatchObject({ client: { id: client } })
  expect(await app.givesCodeSilently(otherSession, client)).toBe(false)
  const pending = await app.connect(cookie, client)
  const disconnect = await app.request('/api/auth/account/connected-apps/disconnect', { cookie, body: { clientId: client } })
  expect(disconnect.status).toBe(200)
  const second = await connect()
  expect(decodeJwt(first.access_token).consent_id).not.toBe(decodeJwt(second.access_token).consent_id)
  await expect(call(first.access_token)).rejects.toMatchObject({ status: 401 })
  await nothing(await app.exchange(client, pending))
  await nothing(await app.refresh(client, first.refresh_token!))

  const retry = () => app.refresh(client, second.refresh_token!)
  const rotated = await issued(await retry())
  await store.query('update "user" set banned = true where email = $1', [person])
  await nothing(await retry())
  await store.query('update "user" set banned = false where email = $1', [person])
  expect(await issued(await retry())).toEqual(rotated)
  expect((await app.request('/api/auth/sign-out', { cookie, body: {} })).status).toBe(200)
  await nothing(await retry())
  await nothing(await app.refresh(client, rotated.refresh_token!))
  await expect(call(rotated.access_token)).rejects.toMatchObject({ status: 401 })
})
