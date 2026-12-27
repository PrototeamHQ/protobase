import { decodeJwt } from 'jose'
import { expect, it } from 'vitest'
import { issued, issuer, nothing, person } from './support/issuer-matrix'
import { resource } from './support/mcp-app'

it('lists each live client and role once through sign-out, renewal, reconnection and expiry', async () => {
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
  const pending = await app.connect(cookie, clientId)
  const deadline = async () => (await store.query('select expires_at from session where device_name = $1', ['Test Client'])).rows
  const codeExpiry = (await store.query("select expires_at from verification where value like '%authorization_code%'")).rows
  expect(codeExpiry).toEqual([{ expires_at: new Date(Date.now() + 600_000) }])
  expect(await deadline()).toEqual(codeExpiry)
  expect(await list()).toEqual(expected)
  expect((await app.request('/api/auth/sign-out', { cookie, body: {} })).status).toBe(200)
  const response = await app.exchange(clientId, pending)
  expect(response.headers.has('set-cookie')).toBe(false)
  const initial = await issued(response)
  const { expiresIn, updateAge } = (await app.auth.$context).sessionConfig
  const full = new Date(Date.now() + expiresIn * 1000)
  expect(await deadline()).toEqual([{ expires_at: full }])
  expect(await list()).toEqual(expected)
  const call = (token: string) => app.authenticate.forScope('mcp', resource)(new Request(resource, { headers: { authorization: `Bearer ${token}` } }))
  expect(await call(initial.access_token)).toMatchObject({ client: { id: clientId } })
  const sid = decodeJwt(initial.access_token).sid
  const age = async (seconds: number) => store.query(`
    update session set expires_at = statement_timestamp() + $1 * interval '1 second', updated_at = statement_timestamp()
    where id = $2`, [expiresIn - seconds, sid])
  const lifetime = async () => (await store.query('select extract(epoch from expires_at - updated_at)::int as seconds from session where id = $1', [sid])).rows
  await age(updateAge / 2)
  await call(initial.access_token)
  expect(await lifetime()).toEqual([{ seconds: expiresIn - updateAge / 2 }])
  await age(updateAge)
  await call(initial.access_token)
  expect(await lifetime()).toEqual([{ seconds: expiresIn }])
  await age(updateAge)
  await issued(await app.refresh(clientId, initial.refresh_token!))
  expect(await lifetime()).toEqual([{ seconds: expiresIn }])

  const fresh = await connect(await app.signIn(person))
  expect(await list()).toEqual(expected)
  await expect(call(initial.access_token)).rejects.toMatchObject({ status: 401 })
  await nothing(await app.refresh(clientId, initial.refresh_token!))
  const latest = await connect(other)
  const devices = async () => (await store.query('select id from session where device_name = $1', ['Test Client'])).rows
  expect(await devices()).toEqual([{ id: decodeJwt(latest.access_token).sid }])
  expect(await list()).toEqual(expected)
  const expire = (token: string) => store.query('update session set expires_at = $1 where id = $2', [new Date(0), decodeJwt(token).sid])
  await expect(call(fresh.access_token)).rejects.toMatchObject({ status: 401 })
  await expire(fresh.access_token)
  expect(await list()).toEqual(expected)
  const strict = await app.restart({ signInPolicy: { twoFactor: 'required' } })
  await nothing(await strict.refresh(clientId, latest.refresh_token!))
  await expire(latest.access_token)
  await expect(call(latest.access_token)).rejects.toMatchObject({ status: 401 })
  await nothing(await app.refresh(clientId, latest.refresh_token!))
  expect((await store.query('select expires_at from session where id = $1', [decodeJwt(latest.access_token).sid])).rows).toEqual([{ expires_at: new Date(0) }])
  expect(await list()).toEqual([])
})
