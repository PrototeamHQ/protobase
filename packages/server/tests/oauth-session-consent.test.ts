import { decodeJwt } from 'jose'
import { expect, it } from 'vitest'
import { alternate, issued, issuer, nothing, person } from './support/issuer-matrix'
import { resource } from './support/mcp-app'

it('binds Allow, code, refresh, retry and access to the same live connection', async () => {
  const app = await issuer()
  const { cookie, store } = app
  const client = await app.register()
  const otherSession = await app.signIn(person)
  const single = await app.restart({ mcp: true })
  const { location } = await single.authorize(cookie, client, { scope: 'mcp' })
  const signed = app.queryOf(location)
  expect(new URLSearchParams(signed).get('resource')).toBe(resource)
  expect(new URLSearchParams(signed).get('connection_session')).toBe('true')
  await nothing(await app.answer(otherSession, signed))
  await nothing(await app.request('/api/auth/oauth2/consent', { cookie, body: { accept: true, oauth_query: signed, scope: 'openid' } }))
  expect(await app.consents(person)).toEqual([])

  const connect = async () => issued(await app.exchange(client, await app.connect(cookie, client, { resource })))
  const first = await connect()
  const browser = await (await app.request('/api/auth/get-session', { cookie })).json() as { session: { id: string } }
  expect(decodeJwt(first.access_token).sid).not.toBe(browser.session.id)
  const call = (token: string) => app.authenticate.forScope('mcp', resource)(new Request(resource, { headers: { authorization: `Bearer ${token}` } }))
  expect(await call(first.access_token)).toMatchObject({ client: { id: client } })
  expect(await single.givesCodeSilently(otherSession, client)).toBe(false)
  const pending = await app.connect(cookie, client, { resource: alternate })
  expect(await call(first.access_token)).toMatchObject({ client: { id: client } })
  const disconnect = await app.request('/api/auth/account/connected-apps/disconnect', { cookie, body: { clientId: client } })
  expect(disconnect.status).toBe(200)
  expect((await store.query('select id from session where device_name = $1', ['Test Client'])).rows).toEqual([])
  const second = await connect()
  expect(decodeJwt(first.access_token).consent_id).not.toBe(decodeJwt(second.access_token).consent_id)
  await expect(call(first.access_token)).rejects.toMatchObject({ status: 401 })
  await nothing(await app.exchange(client, pending))
  await nothing(await app.refresh(client, first.refresh_token!))

  const retry = () => app.refresh(client, second.refresh_token!)
  const rotated = await issued(await retry())
  await store.query('update "user" set banned = true where email = $1', [person])
  await nothing(await retry())
  await expect(call(rotated.access_token)).rejects.toMatchObject({ status: 401 })
  await store.query('update "user" set banned = false where email = $1', [person])
  expect(await issued(await retry())).toEqual(rotated)
  expect((await app.request('/api/auth/sign-out', { cookie, body: {} })).status).toBe(200)
  expect(await issued(await retry())).toEqual(rotated)
  expect(await call(rotated.access_token)).toMatchObject({ client: { id: client } })
  const devices = await app.request('/api/auth/list-sessions', { cookie: otherSession })
  const listed = await devices.json() as { deviceName?: string; revokeId?: string; id: string }[]
  expect(listed).toHaveLength(2)
  const device = listed.find((row) => row.deviceName === 'Test Client')!
  const sid = decodeJwt(rotated.access_token).sid
  expect(device).toMatchObject({ id: sid, revokeId: `connection:${sid}` })
  expect(device).not.toHaveProperty('token')
  const { rows } = await store.query('select token from session where id = $1', [sid])
  expect(JSON.stringify([listed, rotated])).not.toContain(rows[0].token)
  expect(await (await app.auth.$context).internalAdapter.findSession(rows[0].token)).toBeNull()
  const end = await app.request('/api/auth/account/end-connection', { cookie: otherSession, body: { id: device.id } })
  expect(end.status).toBe(200)
  await nothing(await retry())
  await nothing(await app.refresh(client, rotated.refresh_token!))
  await expect(call(rotated.access_token)).rejects.toMatchObject({ status: 401 })
})
