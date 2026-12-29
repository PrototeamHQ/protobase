import { expect, it, vi } from 'vitest'
import { createAuthSession } from './auth'

vi.mock('@simplewebauthn/browser', async (original) => ({
  ...(await original<typeof import('@simplewebauthn/browser')>()),
  startAuthentication: async ({ optionsJSON }: { optionsJSON: { rpId?: string } }) => ({ id: 'c1', response: { signedFor: optionsJSON.rpId }, clientExtensionResults: {} }),
}))

const serve = (answer: (path: string) => Response) => {
  const requests: Array<{ url: string; body: unknown }> = []
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    requests.push({ url: request.url.replace('http://localhost/api/auth', ''), body: await request.json() })
    return answer(new URL(request.url).pathname)
  }) as typeof globalThis.fetch
  return { requests, authorize: createAuthSession({ origin: 'http://localhost', fetch }).authorizeDevice }
}

it('sends the secret in the body alone, and fetches no token once the device is authorized', async () => {
  const { requests, authorize } = serve(() => Response.json({ authorized: true }))
  expect(await authorize.verifyCode('s3cret', { method: 'totp', code: '123456' })).toEqual({ authorized: true })
  expect(requests).toEqual([{ url: '/authorize-device/verify-code', body: { secret: 's3cret', method: 'totp', code: '123456' } }])
})

it('asks the browser for a passkey of the domain, and sends its answer for the same link', async () => {
  const { requests, authorize } = serve((path) => Response.json(path.endsWith('options') ? { challenge: 'x', rpId: 'old.example.com' } : { authorized: true }))
  expect(await authorize.verifyPasskey('s3cret', 'old.example.com')).toEqual({ authorized: true })
  expect(requests).toEqual([
    { url: '/authorize-device/passkey-options', body: { secret: 's3cret', rpId: 'old.example.com' } },
    { url: '/authorize-device/verify-passkey', body: { secret: 's3cret', response: { id: 'c1', response: { signedFor: 'old.example.com' } } } },
  ])
})

it('rejects with the code of a link that no longer works', async () => {
  const { authorize } = serve(() => Response.json({ code: 'AUTHORIZE_LINK_ENDED', message: 'Ended' }, { status: 410 }))
  await expect(authorize.open('s3cret')).rejects.toMatchObject({ status: 410, code: 'AUTHORIZE_LINK_ENDED' })
})
