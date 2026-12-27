import { createLocalJWKSet, type JSONWebKeySet } from 'jose'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'
import { storeNames } from '../src/better-auth/store/store-names'
import { logoutJobsInput } from '../src/better-auth/openid-provider/session-logouts'
import { modulesSql } from '../src/schema-modules/modules-sql'
import { queueOptions } from '../src/jobs/options'
import { verifyLogoutToken } from '../src/better-auth/logout-token'
import { logoutDeliveryJobName, type LogoutDelivery } from '../src/better-auth/openid-provider/logout-delivery'
import { addressSubject, sessionSid } from '../src/better-auth/openid-provider/session-ids'
import { origin } from './support/mcp-app'
import { phoneCallback, serveOpenId } from './support/openid-provider-app'

const shop = 'https://shop.example.app'
const farm = 'https://farm.example.app'

afterEach(() => {
  vi.unstubAllGlobals()
})

const signedInPhone = async () => {
  const database = await openPostgresDatabase('auth')
  const pool = database.pool()
  const store = { dialect: database.dialect, query: async (text: string, params?: readonly unknown[]) => ({ rows: (await pool.query(text, params as unknown[])).rows }) }
  const app = await serveOpenId({ db: database.db, store }, { openIdProvider: { subject: 'address', audiences: ['https://*.example.app'] } })
  await database.exec(modulesSql({ jobs: logoutJobsInput(storeNames(app.auth)) }))
  const phone = await app.registerPhone()
  const tokens = await app.codeFlow(phone, 'ana@example.com', phoneCallback, 'openid email profile offline_access')
  const session = async () => (await app.store.query<{ id: string; token: string }>(`select s.id, s.token from session s join oauth_access_token t on t.session_id = s.id where t.client_id = $1`, [phone.clientId])).rows[0]!
  const endSession = async () => (await app.auth.$context).internalAdapter.deleteSession((await session()).token)
  const audiences = async () => (await app.store.query<{ audience: string }>(`select audience from session_audience order by audience`)).rows.map(({ audience }) => audience)
  const enqueued = async () => (await pool.query<{ data: LogoutDelivery }>(`select data from jobs.job where name = $1 order by data->>'audience'`, [logoutDeliveryJobName])).rows.map(({ data }) => data)
  const exchange = () => app.exchange(phone, tokens.access_token, shop)
  return { app, phone, tokens, session, endSession, audiences, enqueued, exchange, pool }
}

// Hold the session on a third connection until both requests are in the database, in a known order.
// The second request's statement snapshot then predates the first one's commit.
const race = async (first: 'exchange' | 'delete') => {
  const { session, exchange, pool, enqueued, audiences } = await signedInPhone()
  const { id } = await session()
  const holder = await pool.connect()
  const remove = () => pool.query('delete from session where id = $1', [id])
  const waiting = (count: number) => vi.waitFor(async () => {
    const { rows } = await pool.query(`select count(*)::int as n from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock' and state = 'active'`)
    expect(rows[0].n).toBe(count)
  }, { timeout: 5000 })
  try {
    await holder.query('begin')
    await holder.query('select id from session where id = $1 for update', [id])
    const one = first === 'exchange' ? { proof: exchange() } : { deletion: remove() }
    await waiting(1)
    const proof = one.proof ?? exchange()
    const deletion = one.deletion ?? remove()
    await waiting(2)
    await holder.query('commit')
    const [response, result] = await Promise.all([proof, deletion])
    expect(result.rowCount).toBe(1)
    expect(await audiences()).toEqual([])
    return { response, id, enqueued, exchange }
  } finally {
    await holder.query('rollback')
    holder.release()
  }
}

describe.skipIf(!(await postgresTemplateReady('auth')))('back-channel logout from the provider', () => {
  it('notes each origin a session got ID tokens for once, and sends each a logout when the session ends', async () => {
    const { app, phone, tokens, session, endSession, audiences, enqueued } = await signedInPhone()
    for (const audience of [shop, farm, shop]) expect((await app.exchange(phone, tokens.access_token, audience)).status).toBe(200)
    expect(await audiences()).toEqual([farm, shop])
    const { id } = await session()
    await endSession()
    const sub = await addressSubject('ana@example.com')
    expect(await enqueued()).toEqual([
      { audience: farm, sub, sid: await sessionSid(farm, id) },
      { audience: shop, sub, sid: await sessionSid(shop, id) },
    ])
    // The first logout before any worker starts gets the same retry settings as the worker's queue.
    const options = queueOptions(app.auth.backchannelLogoutJobs[0]!.options)
    const jobs = await app.store.query('select retry_limit, retry_delay, retry_backoff, retry_delay_max from jobs.job')
    const retry = { retry_limit: options.retryLimit, retry_delay: options.retryDelay, retry_backoff: options.retryBackoff, retry_delay_max: options.retryDelayMax }
    expect(jobs.rows).toEqual([retry, retry])
    // The session's notes go with it.
    expect(await audiences()).toEqual([])
  })

  it('sends none when a session that expired is deleted', async () => {
    const { app, phone, tokens, session, endSession, enqueued } = await signedInPhone()
    expect((await app.exchange(phone, tokens.access_token, shop)).status).toBe(200)
    await app.store.query(`update session set expires_at = now() - interval '1 minute' where id = $1`, [(await session()).id])
    await endSession()
    expect(await enqueued()).toEqual([])
  })

  it('queues the first origin even when a direct delete started before registration committed', async () => {
    const { response, id, enqueued } = await race('exchange')
    expect(response.status, await response.clone().text()).toBe(200)
    expect(await enqueued()).toEqual([{ audience: shop, sub: await addressSubject('ana@example.com'), sid: await sessionSid(shop, id) }])
  })

  it('refuses the proof if deletion wins, including a later exchange whose token lost its session', async () => {
    const { response, enqueued, exchange } = await race('delete')
    for (const refused of [response, await exchange()]) {
      expect(refused.status).toBe(400)
      const body = await refused.json()
      expect(body).toMatchObject({ error: 'invalid_grant' })
      expect(body).not.toHaveProperty('access_token')
    }
    expect(await enqueued()).toEqual([])
  })

  it('rolls back the jobs with the deletion, keeping the session and its audience', async () => {
    const { session, exchange, pool, enqueued, audiences } = await signedInPhone()
    expect((await exchange()).status).toBe(200)
    const { id } = await session()
    const tx = await pool.connect()
    try {
      await tx.query('begin')
      await tx.query('delete from session where id = $1', [id])
      expect((await tx.query('select name from jobs.job')).rows).toEqual([{ name: logoutDeliveryJobName }])
      expect(await enqueued()).toEqual([])
    } finally {
      await tx.query('rollback')
      tx.release()
    }
    expect((await session()).id).toBe(id)
    expect(await audiences()).toEqual([shop])
    expect(await enqueued()).toEqual([])
  })

  it('queues nothing for a cancelled delete, then delivers on a user deletion that cascades to the session', async () => {
    const { session, exchange, pool, audiences, enqueued } = await signedInPhone()
    expect((await exchange()).status).toBe(200)
    const { id } = await session()
    await pool.query(`create function cancel_delete() returns trigger language plpgsql as $$ begin return null; end $$;
      create trigger cancel_delete before delete on session for each row execute function cancel_delete()`)
    expect((await pool.query('delete from session where id = $1', [id])).rowCount).toBe(0)
    expect(await enqueued()).toEqual([])
    expect(await audiences()).toEqual([shop])
    await pool.query('drop trigger cancel_delete on session')
    await pool.query('delete from "user" where id = (select user_id from session where id = $1)', [id])
    expect(await audiences()).toEqual([])
    expect(await enqueued()).toEqual([{ audience: shop, sub: await addressSubject('ana@example.com'), sid: await sessionSid(shop, id) }])
  })

  it('keeps the session if enqueue fails', async () => {
    const { session, exchange, pool, audiences, enqueued } = await signedInPhone()
    expect((await exchange()).status).toBe(200)
    const { id } = await session()
    await pool.query("alter table jobs.job add constraint refuse_jobs check (false)")
    await expect(pool.query('delete from session where id = $1', [id])).rejects.toThrow('refuse_jobs')
    expect((await session()).id).toBe(id)
    expect(await audiences()).toEqual([shop])
    expect(await enqueued()).toEqual([])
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
