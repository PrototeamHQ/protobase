import { describe, expect, it } from 'vitest'
import type { AnalyticsSettings } from './consent/consent-settings'
import type { Deps } from './deps'
import { createMeta } from './meta'
import type { Session } from './types'

const provider = { url: 'https://central.example.com/api/consent', publicKey: 'provider-public-key-pem', token: 'provider-reader-token' }
const analytics: AnalyticsSettings = { posthog: { key: 'phc_project', host: 'https://eu.i.posthog.com' }, consentUrl: 'https://example.com/privacy/consent', provider }
const serverOnly = [provider.url, provider.publicKey, provider.token]

const deps = { registry: { entries: [] }, views: [], bottomBars: [], pages: [], plugins: [], sources: [], analytics } as unknown as Deps
const meta = createMeta(deps, 'App')

const callers: Record<string, Session> = {
  visitor: { user: { id: 0, roles: ['anon'] }, anonymous: true },
  user: { user: { id: 1, roles: ['sales'] } },
  admin: { user: { id: 2, roles: ['admin'] } },
}

describe('analytics in /meta', () => {
  it.each(Object.keys(callers))('names none of the consent provider to the %s', async (caller) => {
    const json = JSON.stringify((await meta.forCaller(callers[caller]!)).body)
    for (const value of serverOnly) expect(json).not.toContain(value)
    expect(json).not.toContain('provider')
  })

  it('names the PostHog project and the consent page, and no more, to someone signed in', async () => {
    for (const caller of [callers.user!, callers.admin!])
      expect((await meta.forCaller(caller)).body.analytics).toStrictEqual({ posthog: analytics.posthog, consentUrl: analytics.consentUrl })
  })

  it('names no analytics to a visitor', async () => {
    expect((await meta.forCaller(callers.visitor!)).body).not.toHaveProperty('analytics')
  })
})
