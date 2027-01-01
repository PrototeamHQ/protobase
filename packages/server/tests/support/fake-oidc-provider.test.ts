import { decodeJwt } from 'jose'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { backchannelLogoutEvent, logoutTokenProblem, logoutTokenSeconds, logoutTokenType } from '../../src/better-auth/logout-token'
import { signInTokenProblem, signInTokenSeconds } from '../../src/better-auth/sign-in-token'
import { startFakeOidcProvider } from './fake-oidc-provider'

const issuer = 'https://auth.platform.example'
const client = { clientId: 'localhost', clientSecret: 'platform-client-secret' }

// Advances the clock across a whole-second boundary on every Date read, as can happen on real wall-clock time
// between two separate `new Date()` calls.
const withCrossingClock = async <T>(run: () => Promise<T>) => {
  const previous = globalThis.Date
  const startMs = Date.UTC(2026, 7, 1, 0, 0, 0, 999)
  let reads = 0
  const nextMs = () => startMs + reads++
  globalThis.Date = new Proxy(previous, {
    construct: (target, args: unknown[]) => (args.length ? new target(...(args as [number])) : new target(nextMs())),
    apply: () => new previous(nextMs()).toString(),
    get: (target, property, receiver) => (property === 'now' ? nextMs : Reflect.get(target, property, receiver)),
  })
  try {
    return await run()
  } finally {
    globalThis.Date = previous
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fake OIDC provider tokens', () => {
  it('keeps exp - iat within the requested lifetime when the clock crosses a second boundary', async () => {
    const provider = await startFakeOidcProvider({ issuer, client })
    const now = Date.UTC(2026, 7, 1, 0, 0, 1, 0)

    const signInToken = await withCrossingClock(() =>
      provider.idToken({ sub: '4242', email: 'octo@example.com', email_verified: true, sid: 'phone' }),
    )
    const signInClaims = decodeJwt(signInToken)
    expect(signInClaims.exp! - signInClaims.iat!).toBe(signInTokenSeconds)
    expect(signInTokenProblem(signInClaims, client.clientId, now)).toBeUndefined()

    const logoutToken = await withCrossingClock(() =>
      provider.idToken(
        { sub: '4242', sid: 'phone', jti: 'logout', events: { [backchannelLogoutEvent]: {} } },
        { lifetime: '2m', typ: logoutTokenType },
      ),
    )
    const logoutClaims = decodeJwt(logoutToken)
    expect(logoutClaims.exp! - logoutClaims.iat!).toBe(logoutTokenSeconds)
    expect(logoutTokenProblem(logoutClaims, client.clientId, now)).toBeUndefined()
  })

  it('keeps exp - iat at 5 minutes on tokens exchanged from the token endpoint across a second boundary', async () => {
    const provider = await startFakeOidcProvider({ issuer, client })
    const { code } = provider.approve(
      `${issuer}/authorize?redirect_uri=http://localhost:5173/cb&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&state=s&nonce=n`,
      { sub: '4242', email: 'octo@example.com' },
    )
    const response = await withCrossingClock(() =>
      fetch(`${issuer}/token`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          authorization: `Basic ${btoa(`${client.clientId}:${client.clientSecret}`)}`,
        },
        body: new URLSearchParams({ code, code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', redirect_uri: 'http://localhost:5173/cb' }).toString(),
      }),
    )
    expect(response.status).toBe(200)
    const { id_token } = (await response.json()) as { id_token: string }
    const claims = decodeJwt(id_token)
    expect(claims.exp! - claims.iat!).toBe(signInTokenSeconds)
  })
})
