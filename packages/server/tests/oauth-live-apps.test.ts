import { decodeJwt } from 'jose'
import { expect, it } from 'vitest'
import { issued, issuer, person } from './support/issuer-matrix'

it('lists each live client and role once across sessions, sign-out, reconnection and expiry', async () => {
  const app = await issuer({ mcp: true })
  const { cookie, store } = app
  const clientId = await app.register()
  const other = await app.signIn(person)
  const list = async () => {
    const response = await app.request('/api/auth/account/connected-apps', { cookie: other })
    expect(response.status).toBe(200)
    const { apps } = await response.json() as { apps: { clientId: string; access: unknown[] }[] }
    return apps.map(({ clientId, access }) => ({ clientId, access }))
  }
  const connect = async (session: string) => issued(await app.exchange(clientId, await app.connect(session, clientId)))
  const expected = [{ clientId, access: [{ role: 'Superuser' }] }]
  await connect(cookie)
  expect(await list()).toEqual(expected)
  expect((await app.request('/api/auth/sign-out', { cookie, body: {} })).status).toBe(200)
  expect(await list()).toEqual([])
  const fresh = await connect(await app.signIn(person))
  expect(await list()).toEqual(expected)
  const concurrent = await connect(await app.signIn(person))
  expect(await list()).toEqual(expected)
  const expire = (token: string) => store.query('update session set expires_at = $1 where id = $2', [new Date(0), decodeJwt(token).sid])
  await expire(fresh.access_token)
  expect(await list()).toEqual(expected)
  await expire(concurrent.access_token)
  expect(await list()).toEqual([])
})
