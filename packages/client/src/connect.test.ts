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

it('passes the name of the connect page function through setup status', async () => {
  const mcp = { url: 'https://app.example/api/mcp', connectPageSection: 'choices' }
  expect((await answering({ mcp }).status()).mcp).toEqual(mcp)
})
