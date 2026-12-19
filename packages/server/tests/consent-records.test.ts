import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose'
import { Kysely, sql } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { betterAuthAuthenticator } from '../src/better-auth/authenticator'
import { createAuth } from '../src/better-auth/create-auth'
import { createUser } from '../src/better-auth/users'
import type { AnalyticsOptions, ConsentRecordsOptions } from '../src/consent/consent-settings'
import { verifyConsentToken } from '../src/consent/consent-token'
import { recordUserConsent } from '../src/consent/record-user-consent'
import { createAdmin } from '../src/create-admin'
import { openSnapshotDb, settled } from '../../../test-support/sql-snapshot'

// Real scrypt hashing runs on this thread, CPU work a busy machine stretches past 5 s.
vi.setConfig({ testTimeout: 30_000 })

const origin = 'http://localhost:5173'
const secret = 'test-secret-test-secret-test-secret-1234'
const password = 'correct horse battery'
const analytics: AnalyticsOptions = { posthog: { key: 'phc_project', host: 'https://eu.i.posthog.com' }, consentUrl: 'https://example.com/privacy/consent' }

// A choice as cookieconsent's getCookie() gives it
const choice = (consentId: string, accepted: string[], at = '2026-08-01T00:00:00.000Z') => ({
  consentId,
  acceptType: accepted.includes('analytics') ? 'all' : 'necessary',
  acceptedCategories: accepted,
  rejectedCategories: accepted.includes('analytics') ? [] : ['analytics'],
  revision: 2,
  consentTimestamp: at,
  lastConsentTimestamp: at,
})

/** An app keeping its own consent records on a fresh auth store, with Ann and an admin, Ann signed in. */
const serve = async (records: true | ConsentRecordsOptions = true) => {
  const store = await openSnapshotDb('auth')
  const auth = createAuth({ database: { dialect: store.dialect, type: 'postgres' }, baseURL: origin, secret, mailer: false, signInPerMinute: 100, analytics, consentRecords: records })
  await auth.$context
  await settled()
  await createUser(auth, { email: 'root@example.com', password })
  await createUser(auth, { email: 'ann@example.com', password })
  const db = new Kysely<any>({ dialect: store.dialect })
  const app = createAdmin({ resources: [], db, authenticate: betterAuthAuthenticator({ auth, tenant: 1 }), auth })
  const request = (path: string, init: { body?: unknown; cookie?: string; token?: string } = {}) =>
    app.request(`${origin}${path}`, {
      method: init.body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', origin, ...(init.cookie && { cookie: init.cookie }), ...(init.token && { authorization: `Bearer ${init.token}` }) },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    })
  const signIn = async (email: string) => {
    const signedIn = await request('/api/auth/sign-in/email', { body: { email, password } })
    expect(signedIn.status).toBe(200)
    const cookie = signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
    const { token } = (await (await request('/api/auth/token', { cookie })).json()) as { token: string }
    return { cookie, token }
  }
  return { auth, db, request, signIn }
}

describe("an app's own consent records", () => {
  it("record a visitor's choice, link it to them as they sign in, and answer their latest", async () => {
    const { request, signIn } = await serve()
    const visitor = await request('/api/consent', { body: choice('browser-ann-0001', ['necessary', 'analytics']) })
    expect(visitor.status).toBe(201)

    const { token } = await signIn('ann@example.com')
    expect(await (await request('/api/consent', { token })).json()).toEqual({ consent: null })
    const banner = `cc_cookie=${encodeURIComponent(JSON.stringify({ consentId: 'browser-ann-0001' }))}`
    const linked = (await (await request('/api/consent', { token, cookie: banner })).json()) as { consent: { id: string; analytics: boolean } }
    expect(linked.consent).toMatchObject({ analytics: true })

    const withdrawn = await request('/api/consent', { token, body: choice('browser-ann-0001', ['necessary'], '2026-08-01T00:10:00.000Z') })
    expect(withdrawn.status).toBe(201)
    expect(await (await request('/api/consent', { token, cookie: banner })).json()).toMatchObject({ consent: { analytics: false } })
  })

  it('refuse every change and removal of a record, the owner included', async () => {
    const { db, request } = await serve()
    await request('/api/consent', { body: choice('browser-bob-0001', ['necessary']) })
    await expect(sql`update "consent"."records" set "accepted" = '{analytics}'`.execute(db)).rejects.toThrow('consent records are append-only: UPDATE is refused')
    await expect(sql`delete from "consent"."records"`.execute(db)).rejects.toThrow('consent records are append-only: DELETE is refused')
    await expect(sql`truncate "consent"."records"`.execute(db)).rejects.toThrow('consent records are append-only: TRUNCATE is refused')
  })

  it('refuse a choice no banner gives', async () => {
    const { request } = await serve()
    const wrong = await request('/api/consent', { body: { consentId: 'x' } })
    expect(wrong.status).toBe(400)
  })

  it("take a choice the deployment got elsewhere, as the person's latest", async () => {
    const { auth, db, request, signIn } = await serve()
    await recordUserConsent(auth, db, { email: 'Ann@example.com', given: true, source: 'support ticket 812', at: new Date('2026-08-01T00:00:00Z') })
    const { token } = await signIn('ann@example.com')
    expect(await (await request('/api/consent', { token })).json()).toMatchObject({ consent: { analytics: true } })
    await expect(recordUserConsent(auth, db, { email: 'nobody@example.com', given: true, source: 'import' })).rejects.toThrow('No user with email nobody@example.com')
  })

  it("sign a person's latest choice for another app as a provider, for a reader role alone", async () => {
    const { privateKey, publicKey } = await generateKeyPair('EdDSA', { extractable: true })
    const { auth, db, request, signIn } = await serve({ signingKey: await exportPKCS8(privateKey) })
    await recordUserConsent(auth, db, { email: 'ann@example.com', given: true, source: 'banner', at: new Date('2026-08-01T00:00:00Z') })
    const admin = await signIn('root@example.com')
    const ann = await signIn('ann@example.com')
    expect((await request('/api/consent/token', { token: ann.token, body: { email: 'ann@example.com' } })).status).toBe(403)
    const { token } = (await (await request('/api/consent/token', { token: admin.token, body: { email: 'ann@example.com' } })).json()) as { token: string }
    expect((await verifyConsentToken(await exportSPKI(publicKey), token, 'ann@example.com', new Date())).state).toMatchObject({ analytics: true })
  })
})
