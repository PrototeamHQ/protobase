import { decodeJwt } from 'jose'
import { expect, it } from 'vitest'
import { issued, issuer, nothing, person } from './support/issuer-matrix'
import { resource } from './support/mcp-app'

it('extends an active connection on MCP use and refresh only at the session threshold', async () => {
  const app = await issuer({ mcp: true })
  const { cookie, store } = app
  const clientId = await app.register()
  const initial = await issued(await app.exchange(clientId, await app.connect(cookie, clientId)))
  const { expiresIn, updateAge } = (await app.auth.$context).sessionConfig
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
  const api = new Request(resource, { headers: { authorization: `Bearer ${initial.access_token}` } })
  await expect(app.authenticate(api)).rejects.toMatchObject({ status: 403, slug: 'insufficient-scope' })
  expect(await lifetime()).toEqual([{ seconds: expiresIn - updateAge }])
  await call(initial.access_token)
  expect(await lifetime()).toEqual([{ seconds: expiresIn }])
  await age(updateAge)
  const retry = () => app.refresh(clientId, initial.refresh_token!)
  const rotated = await issued(await retry())
  expect(await lifetime()).toEqual([{ seconds: expiresIn }])

  await store.query('update "user" set banned = true where email = $1', [person])
  await nothing(await retry())
  await expect(call(rotated.access_token)).rejects.toMatchObject({ status: 401 })
  await store.query('update "user" set banned = false where email = $1', [person])
  expect(await issued(await retry())).toEqual(rotated)
})
