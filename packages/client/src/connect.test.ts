import { expect, it } from 'vitest'
import { createAuthSession } from './auth'

const answering = (body: object) => createAuthSession({ origin: 'http://localhost', fetch: (async () => Response.json(body)) as typeof fetch })

it('keeps the approved connection id separate from the redirect', async () => {
  const url = 'https://client.example/callback?code=approved'
  const session = answering({ redirect: true, url, consent_id: 'connection' })
  expect(await session.connect.answer(true, 'sig=x')).toEqual({ url, consentId: 'connection' })
  const denial = 'https://client.example/callback?error=access_denied'
  expect(await answering({ url: denial }).connect.answer(false, 'sig=x')).toStrictEqual({ url: denial })
})

it('takes only the MCP address from setup status', async () => {
  const url = 'https://app.example/api/mcp'
  expect((await answering({ mcp: { url, connectPageSection: 'choices' } }).status()).mcp).toEqual({ url })
})
