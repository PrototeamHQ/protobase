import { expect, it } from 'vitest'
import { issued, issuer, nothing } from './support/issuer-matrix'
import { resource } from './support/mcp-app'

it('never turns a shared grant into a standalone MCP permission', async () => {
  const shared = await issuer({ mcp: true })
  const { cookie } = shared
  const id = await shared.register()
  const screen = await shared.authorize(cookie, id)
  const signed = shared.queryOf(screen.location)
  const first = await issued(await shared.exchange(id, await shared.connect(cookie, id)))
  const rotated = await issued(await shared.refresh(id, first.refresh_token!))
  const pending = await shared.connect(cookie, id)

  const standalone = await shared.restart({ openIdProvider: undefined })
  const call = (token: string) => standalone.authenticate.forScope('mcp', resource)(new Request(resource, { headers: { authorization: `Bearer ${token}` } }))
  const list = () => standalone.request('/api/auth/account/connected-apps', { cookie })
  expect(await (await list()).json()).toEqual({ apps: [] })
  await standalone.asksAgain(cookie, id)
  await nothing(await standalone.resume(cookie, signed))
  await nothing(await standalone.answer(cookie, signed))
  await nothing(await standalone.exchange(id, pending))
  await nothing(await standalone.refresh(id, rotated.refresh_token!))
  await nothing(await standalone.refresh(id, first.refresh_token!))
  await expect(call(rotated.access_token)).rejects.toMatchObject({ status: 401 })

  const devices = await standalone.request('/api/auth/list-sessions', { cookie })
  const rows = await devices.json() as { id: string; deviceName?: string }[]
  const retained = rows.filter((row) => row.deviceName === 'Test Client')
  expect(retained).toHaveLength(2)
  for (const { id } of retained) {
    expect(id).toEqual(expect.any(String))
    expect((await standalone.request('/api/auth/account/end-session', { cookie, body: { id } })).status).toBe(200)
  }
  expect((await shared.store.query('select id from session where device_name is not null')).rows).toEqual([])

  const own = await issued(await standalone.exchange(id, await standalone.connect(cookie, id)))
  const session = await call(own.access_token)
  expect(session).toMatchObject({ client: { id } })
  expect(session.client).not.toHaveProperty('consentId')
  await expect(call(rotated.access_token)).rejects.toMatchObject({ status: 401 })
})
