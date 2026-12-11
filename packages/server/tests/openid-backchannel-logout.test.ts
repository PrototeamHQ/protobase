import { createLocalJWKSet, type JSONWebKeySet } from 'jose'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { clearCurrentJobs, setCurrentJobs, type JobsEnqueuer } from '../src/jobs/current'
import type { EnqueuedJob, JobDefinition } from '../src/jobs/job-types'
import { verifyLogoutToken } from '../src/better-auth/logout-token'
import { logoutDeliveryJobName, type LogoutDelivery } from '../src/better-auth/openid-provider/logout-delivery'
import { addressSubject, sessionSid } from '../src/better-auth/openid-provider/session-ids'
import { mcpStores, origin, type McpStores } from './support/mcp-app'
import { phoneCallback, serveOpenId } from './support/openid-provider-app'

// The OpenID provider's back-channel logout: the origins a session got ID tokens for through the token exchange are
// noted against it, and its end, but not its expiry, sends each of them a logout token, through a job.

let stores: McpStores
beforeAll(async () => {
  stores = await mcpStores()
})
afterAll(async () => {
  await stores.fixture.db.destroy()
})

const shop = 'https://shop.example.app'
const farm = 'https://farm.example.app'

// The jobs runtime, as far as the provider reaches it: it keeps what is enqueued.
let runtime: JobsEnqueuer | undefined
afterEach(() => {
  if (runtime) clearCurrentJobs(runtime)
  runtime = undefined
  vi.unstubAllGlobals()
})
const keepJobs = (jobs: JobDefinition[]) => {
  const enqueued: LogoutDelivery[] = []
  runtime = {
    enqueue: async () => 'job',
    enqueueMany: async (_definition, _db, many: readonly EnqueuedJob[]) => {
      enqueued.push(...many.map(({ payload }) => payload as LogoutDelivery))
      return many.map(() => 'job')
    },
    definition: (name) => jobs.find((job) => job.name === name),
    wake: () => {},
  }
  setCurrentJobs(runtime)
  return enqueued
}

const signedInPhone = async () => {
  const app = await serveOpenId(stores, { openIdProvider: { subject: 'address', audiences: ['https://*.example.app'] } })
  const phone = await app.registerPhone()
  const tokens = await app.codeFlow(phone, 'ana@example.com', phoneCallback, 'openid email profile offline_access')
  const session = async () => (await app.store.query<{ id: string; token: string }>(`select s.id, s.token from session s join oauth_access_token t on t.session_id = s.id where t.client_id = $1`, [phone.clientId])).rows[0]!
  const endSession = async () => (await app.auth.$context).internalAdapter.deleteSession((await session()).token)
  const audiences = async () => (await app.store.query<{ audience: string }>(`select audience from session_audience order by audience`)).rows.map(({ audience }) => audience)
  return { app, phone, tokens, session, endSession, audiences }
}

describe('back-channel logout from the provider', () => {
  it('notes each origin a session got ID tokens for once, and sends each a logout when the session ends', async () => {
    const { app, phone, tokens, session, endSession, audiences } = await signedInPhone()
    const enqueued = keepJobs(app.auth.backchannelLogoutJobs)
    for (const audience of [shop, farm, shop]) expect((await app.exchange(phone, tokens.access_token, audience)).status).toBe(200)
    expect(await audiences()).toEqual([farm, shop])
    const { id } = await session()
    await endSession()
    const sub = await addressSubject('ana@example.com')
    expect(enqueued).toEqual([
      { audience: farm, sub, sid: await sessionSid(farm, id) },
      { audience: shop, sub, sid: await sessionSid(shop, id) },
    ])
    // The session's notes go with it.
    expect(await audiences()).toEqual([])
  })

  it('sends none when a session that expired is deleted', async () => {
    const { app, phone, tokens, session, endSession } = await signedInPhone()
    const enqueued = keepJobs(app.auth.backchannelLogoutJobs)
    expect((await app.exchange(phone, tokens.access_token, shop)).status).toBe(200)
    await app.store.query(`update session set expires_at = now() - interval '1 minute' where id = $1`, [(await session()).id])
    await endSession()
    expect(enqueued).toEqual([])
  })

  it("delivers a logout token the origin's back-channel logout takes, and tries again until it answers 200", async () => {
    const { app } = await signedInPhone()
    const [job] = app.auth.backchannelLogoutJobs
    expect(job!.name).toBe(logoutDeliveryJobName)
    const posted: { url: string; token: string }[] = []
    let status = 503
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      posted.push({ url: String(input), token: new URLSearchParams(String(init!.body)).get('logout_token')! })
      return new Response(null, { status })
    })
    const delivery = { audience: shop, sub: 'person', sid: 'phone-session' }
    const run = () => job!.options.run(delivery, { signal: new AbortController().signal } as never)
    await expect(run()).rejects.toThrow('answered 503')
    status = 200
    await run()
    expect(posted.map(({ url }) => url)).toEqual([`${shop}/api/auth/backchannel-logout`, `${shop}/api/auth/backchannel-logout`])
    const keys = (await (await app.request('/api/auth/jwks')).json()) as JSONWebKeySet
    const claims = await verifyLogoutToken(posted[1]!.token, { jwks: createLocalJWKSet(keys), issuer: origin, audience: shop, algorithms: ['EdDSA'] }, shop)
    expect(claims).toMatchObject({ iss: origin, aud: shop, sub: 'person', sid: 'phone-session' })
    expect(posted[0]!.token).not.toBe(posted[1]!.token)
  })
})
