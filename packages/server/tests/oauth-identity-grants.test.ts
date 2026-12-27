import { expect, it } from 'vitest'
import { checkGrants, exchange, issued, issuer, nothing, signIn } from './support/issuer-matrix'
import { cimdClientId } from './support/mcp-app'

it('limits a declared client at a shared issuer', () => checkGrants('declared'))

it('allows exchange to a current registered identity only with explicit permission', async () => {
  const app = await issuer()
  const caller = await app.registerOperator()
  const target = await app.registerOperator(false)
  const tokens = await issued(await app.exchange(caller, await app.connect(app.cookie, caller, { scope: signIn })))
  const disconnect = await app.request('/api/auth/account/connected-apps/disconnect', { cookie: app.cookie, body: { clientId: caller } })
  expect(disconnect.status).toBe(200)
  const proof = await issued(await app.token(exchange(caller, tokens.access_token, target)))
  expect(Object.keys(proof).sort()).toEqual(['access_token', 'expires_in', 'issued_token_type', 'token_type'])
  const limited = await issued(await app.exchange(target, await app.connect(app.cookie, target, { scope: 'openid email profile' })))
  expect(limited).not.toHaveProperty('refresh_token')
  await nothing(await app.token(exchange(target, limited.access_token, caller)))
  await nothing(await app.token(exchange(caller, limited.access_token, target)))
  await nothing(await app.token(exchange(caller, tokens.access_token, cimdClientId)))
})
