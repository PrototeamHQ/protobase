import { describe, expect, it } from 'vitest'
import { backchannelLogoutEvent } from '../logout-token'
import { deliverLogout, logoutClaims, logoutUrl } from './logout-delivery'

const delivery = { audience: 'https://shop.example.app', sub: 'person', sid: 'phone' }

describe('logoutClaims', () => {
  it('are the origin, subject and sid with the logout event, living two minutes, each with a jti of its own', () => {
    const claims = logoutClaims(delivery, 1000)
    expect(claims).toMatchObject({ aud: delivery.audience, sub: 'person', sid: 'phone', events: { [backchannelLogoutEvent]: {} }, iat: 1000, exp: 1120 })
    expect(logoutClaims(delivery, 1000).jti).not.toBe(claims.jti)
  })
})

describe('logoutUrl', () => {
  it('is the back-channel logout of the origin', () => {
    expect(logoutUrl('https://shop.example.app')).toBe('https://shop.example.app/api/auth/backchannel-logout')
  })
})

describe('deliverLogout', () => {
  const answering = (status: number) => {
    const sent: { url: string; init: RequestInit }[] = []
    const send = (async (url: string, init: RequestInit) => {
      sent.push({ url, init })
      return new Response(null, { status })
    }) as unknown as typeof fetch
    return { sent, send }
  }
  const sign = async (claims: Record<string, unknown>) => `token-for-${String(claims.sid)}`

  it('posts the signed token as the form field logout_token, following no redirect', async () => {
    const { sent, send } = answering(200)
    await deliverLogout(delivery, sign, new AbortController().signal, send)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.url).toBe('https://shop.example.app/api/auth/backchannel-logout')
    expect(sent[0]!.init).toMatchObject({ method: 'POST', redirect: 'manual' })
    expect(new URLSearchParams(String(sent[0]!.init.body)).get('logout_token')).toBe('token-for-phone')
  })

  it('fails on any answer but 200, so the job tries again', async () => {
    for (const status of [204, 302, 400, 503]) await expect(deliverLogout(delivery, sign, new AbortController().signal, answering(status).send)).rejects.toThrow(`answered ${status}`)
  })
})
