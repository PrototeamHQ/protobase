import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AnalyticsOptions } from '../src/better-auth/analytics/analytics-settings'
import { setAnalyticsConsent } from '../src/better-auth/analytics/set-consent'
import { betterAuthAuthenticator } from '../src/better-auth/authenticator'
import { createAuth } from '../src/better-auth/create-auth'
import { createUser } from '../src/better-auth/users'
import { createAdmin } from '../src/create-admin'
import { allResources, createFixtureDb } from '../../../test-support/server'
import { openSnapshotDb, settled } from '../../../test-support/sql-snapshot'

// Real scrypt hashing runs on this thread, CPU work a busy machine stretches past 5 s.
vi.setConfig({ testTimeout: 30_000 })

const origin = 'http://localhost:5173'
const secret = 'test-secret-test-secret-test-secret-1234'
const password = 'correct horse battery'
const analytics: AnalyticsOptions = { posthog: { key: 'phc_project', host: 'https://eu.i.posthog.com' }, consentUrl: 'https://example.com/privacy/consent' }

let fixture: Awaited<ReturnType<typeof createFixtureDb>>
beforeAll(async () => { fixture = await createFixtureDb() })
afterAll(async () => { await fixture.db.destroy() })

/** An app on a fresh auth store, with Ann as its only user, signed in. */
const serve = async (options: AnalyticsOptions | undefined) => {
  const store = await openSnapshotDb('auth')
  const auth = createAuth({ database: { dialect: store.dialect, type: 'postgres' }, baseURL: origin, secret, mailer: false, signInPerMinute: 100, ...(options && { analytics: options }) })
  // Its schema check, which starts once its context is made, finishes before the test's queries.
  await auth.$context
  await settled()
  await createUser(auth, { email: 'ann@example.com', password })
  const app = createAdmin({ resources: allResources, db: fixture.db, authenticate: betterAuthAuthenticator({ auth, tenant: 1 }), auth })
  const request = (path: string, init: { body?: unknown; cookie?: string; token?: string } = {}) =>
    app.request(`${origin}${path}`, {
      method: init.body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', origin, ...(init.cookie && { cookie: init.cookie }), ...(init.token && { authorization: `Bearer ${init.token}` }) },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    })
  const signedIn = await request('/api/auth/sign-in/email', { body: { email: 'ann@example.com', password } })
  expect(signedIn.status).toBe(200)
  const cookie = signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
  const sessionUser = async () => ((await (await request('/api/auth/get-session', { cookie })).json()) as { user: Record<string, unknown> }).user
  const meta = async () => {
    const { token } = (await (await request('/api/auth/token', { cookie })).json()) as { token: string }
    return (await (await request('/api/meta', { token })).json()) as Record<string, unknown>
  }
  return { auth, request, cookie, sessionUser, meta }
}

describe('consent to analytics', () => {
  it('is what the deployment recorded, which the session carries and the person cannot set themselves', async () => {
    const { auth, request, cookie, sessionUser } = await serve(analytics)
    expect(await sessionUser()).toMatchObject({ analyticsConsent: null, analyticsConsentAt: null, analyticsConsentSource: null })

    const at = new Date('2026-07-30T09:30:00Z')
    expect(await setAnalyticsConsent(auth, { email: 'Ann@example.com', given: true, source: 'example.com sign-up, cookie banner v3', at })).toEqual({ email: 'ann@example.com', given: true, at: at.toISOString(), source: 'example.com sign-up, cookie banner v3' })
    expect(await sessionUser()).toMatchObject({ analyticsConsent: true, analyticsConsentAt: at.toISOString(), analyticsConsentSource: 'example.com sign-up, cookie banner v3' })

    const update = await request('/api/auth/update-user', { cookie, body: { analyticsConsent: false } })
    expect(update.status).toBe(400)
    expect(await sessionUser()).toMatchObject({ analyticsConsent: true })

    await setAnalyticsConsent(auth, { email: 'ann@example.com', given: false, source: 'support ticket 812', at })
    expect(await sessionUser()).toMatchObject({ analyticsConsent: false, analyticsConsentSource: 'support ticket 812' })
  })

  it('is named in /meta with the project and the consent page, for someone signed in', async () => {
    const { meta } = await serve(analytics)
    expect((await meta()).analytics).toEqual(analytics)
  })

  it('is not kept, recorded or named while auth.analytics is off', async () => {
    const { auth, sessionUser, meta } = await serve(undefined)
    expect(await sessionUser()).not.toHaveProperty('analyticsConsent')
    await expect(setAnalyticsConsent(auth, { email: 'ann@example.com', given: true, source: 'banner' })).rejects.toThrow('Analytics is off')
    expect(await meta()).not.toHaveProperty('analytics')
  })
})
