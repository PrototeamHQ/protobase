import { decodeJwt, decodeProtectedHeader } from 'jose'
import { describe, expect, it, onTestFinished } from 'vitest'
import { defineTool } from '../src/assistant/tools'
import { createUser } from '../src/better-auth/users'
import { logoutDeliveryJobName, type LogoutDelivery } from '../src/better-auth/openid-provider/logout-delivery'
import { tokenExchangeGrant } from '../src/better-auth/openid-provider/openid-provider-options'
import { recordAudience } from '../src/better-auth/openid-provider/session-audiences'
import { sessionSid } from '../src/better-auth/openid-provider/session-ids'
import { logoutJobsInput } from '../src/better-auth/openid-provider/session-logouts'
import { accessTokenType, idTokenType } from '../src/better-auth/openid-provider/token-exchange'
import { storeNames } from '../src/better-auth/store/store-names'
import { modulesSql } from '../src/schema-modules/modules-sql'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'
import { documentClient, documents } from './support/client-documents'
import { issued } from './support/issuer-matrix'
import { cimdClientId, cimdDocument, origin, password, redirectUri, resource, resultOf, serveMcp, type ServeMcpOptions, type Tokens } from './support/mcp-app'

const serve = async (auth?: ServeMcpOptions['auth'], options: Pick<ServeMcpOptions, 'functions' | 'admin'> = {}) => {
  const database = await openPostgresDatabase('auth')
  const pool = database.pool()
  const existing = { dialect: database.dialect, query: async (text: string, params?: readonly unknown[]) => ({ rows: (await pool.query(text, params as unknown[])).rows }) }
  const restart = (auth?: ServeMcpOptions['auth']) => serveMcp(undefined, { existing, db: database.db, resources: [], auth, ...options })
  const app = await restart(auth)
  await createUser(app.auth, { email: 'root@example.com', password })
  await createUser(app.auth, { email: 'ana@example.com', password, role: 'sales' })
  return { ...app, restart, pool }
}

const proof = (clientId: string, access: string, audience: string) => ({
  client_id: clientId, grant_type: tokenExchangeGrant, subject_token: access, subject_token_type: accessTokenType, requested_token_type: idTokenType, audience,
})

const phone = { name: 'Phone', clientId: 'native', type: 'public' as const, redirectUris: [redirectUri], exchange: true }
const identity = { mcp: undefined, openIdProvider: { clients: [phone], audiences: ['https://*.example.app'] } }

describe.skipIf(!(await postgresTemplateReady('auth')))('OAuth client provenance across requests and deployments', () => {
  describe.each([false, true])('combined issuer %s', (combined) => {
    const grants = ['authorization_code', 'refresh_token']
    const bearer = 'urn:ietf:params:oauth:grant-type:jwt-bearer'

    it.each(documents)('connects, calls MCP and refreshes with $token_endpoint_auth_method', async (document) => {
      const { client_id, redirect_uris: [redirect_uri] } = document
      const { fetchClientMetadata, authenticate } = await documentClient(document)
      const app = await serve({ openIdProvider: combined || undefined, mcp: { fetchClientMetadata } })
      const cookie = await app.signIn('ana@example.com')
      const code = await app.connect(cookie, client_id, { redirect_uri, resource })
      const first = await issued(await app.exchange(client_id, code, {}, { redirect_uri, ...await authenticate() }))
      const call = async (tokens: Tokens) => {
        expect(decodeJwt(tokens.access_token)).toMatchObject({ client_id, aud: resource, scope: 'mcp offline_access' })
        const response = await app.request(resource, {
          body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_resources', arguments: {} } },
          headers: { host: new URL(resource).host, accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25', authorization: `Bearer ${tokens.access_token}` },
        })
        expect(response.status, await response.clone().text()).toBe(200)
        expect((await resultOf(response)).content).toEqual([{ type: 'text', text: '[]' }])
      }
      await call(first)
      if (document.token_endpoint_auth_method === 'private_key_jwt') {
        const unsigned = await app.refresh(client_id, first.refresh_token!)
        expect(unsigned.status).toBe(400)
        expect(await unsigned.json()).toMatchObject({ error: 'invalid_client' })
      }
      await call(await issued(await app.refresh(client_id, first.refresh_token!, {}, await authenticate())))
      expect((await app.pool.query('select grant_types from oauth_client where client_id = $1', [client_id])).rows).toEqual([{ grant_types: grants }])
      const refused = await app.token({ client_id, grant_type: bearer, assertion: first.access_token, ...await authenticate() })
      expect(refused.status).toBe(400)
      expect(await refused.json()).toMatchObject({ error: 'unsupported_grant_type' })
    })

    it('returns and stores only supported self-registration grants', async () => {
      const app = await serve({ openIdProvider: combined || undefined })
      const body = { redirect_uris: [redirectUri], token_endpoint_auth_method: 'none', grant_types: [...grants, bearer, tokenExchangeGrant, 'client_credentials'] }
      for (const extra of [{ grant_types: ['authorization_code', null] }, { token_endpoint_auth_method: 'private_key_jwt', jwks_uri: documents[1].jwks_uri }]) {
        const refused = await app.request('/api/auth/oauth2/register', { body: { ...body, ...extra }, from: null })
        expect(refused.status).toBe(400)
        expect(await refused.json()).toMatchObject({ error: 'invalid_client_metadata' })
      }
      const response = await app.request('/api/auth/oauth2/register', { body, from: null })
      expect(response.status, await response.clone().text()).toBe(201)
      expect(await response.json()).toMatchObject({ grant_types: grants })
      expect((await app.pool.query('select grant_types from oauth_client')).rows).toEqual([{ grant_types: grants }])
    })
  })

  it.each([[`${origin}/api`, 'api', 'mcp'], [resource, 'mcp', 'api']] as const)('keeps the scope of %s through consent, exchange and refresh', async (target, scope, other) => {
    const app = await serve({ oauth: { api: true } })
    const cookie = await app.signIn('ana@example.com')
    const client = await app.register({ scope: 'api mcp offline_access' })
    const invalid = async (response: Response) => {
      expect(response.status, await response.clone().text()).toBe(400)
      expect(await response.json()).toMatchObject({ error: 'invalid_scope' })
    }
    await invalid((await app.authorize(cookie, client, { resource: target, scope: other })).response)
    const params = { resource: target, scope }
    const { location } = await app.authorize(cookie, client, params)
    const resumed = await app.resume(cookie, app.queryOf(location))
    const { url } = await resumed.json() as { url: string }
    const oauth_query = app.queryOf(url)
    expect(new URLSearchParams(oauth_query).get('scope')).toBe(`${scope} offline_access`)
    await invalid(await app.request('/api/auth/oauth2/consent', { cookie, body: { accept: true, oauth_query, scope: other } }))
    expect(await app.consents('ana@example.com')).toEqual([])
    await invalid(await app.exchange(client, await app.connect(cookie, client, params), {}, { scope: other }))
    const issued = await app.exchange(client, await app.connect(cookie, client, { resource: target }))
    expect(issued.status, await issued.clone().text()).toBe(200)
    const tokens = await issued.json() as Tokens
    expect(decodeJwt(tokens.access_token)).toMatchObject({ aud: target, scope: `${scope} offline_access` })
    expect(decodeJwt(tokens.access_token)).not.toHaveProperty('permissions')
    await invalid(await app.refresh(client, tokens.refresh_token!, {}, { scope: `${scope} ${other} offline_access` }))
    const refreshed = await app.refresh(client, tokens.refresh_token!)
    expect(refreshed.status, await refreshed.clone().text()).toBe(200)
    expect(decodeJwt((await refreshed.json() as Tokens).access_token)).toMatchObject({ aud: target, scope: `${scope} offline_access` })
  })

  it.each(['api', undefined])('registers a metadata document without scopes and grants only the API with scope %s', async (scope) => {
    const app = await serve({ oauth: { api: true } })
    const cookie = await app.signIn('ana@example.com')
    const api = `${origin}/api`
    expect(cimdDocument).not.toHaveProperty('scope')
    const code = await app.connect(cookie, cimdClientId, { resource: api, scope })
    const stored = await app.pool.query('select client_discovery_id, scopes from oauth_client where client_id = $1', [cimdClientId])
    expect(stored.rows).toEqual([{ client_discovery_id: 'cimd', scopes: ['api', 'mcp', 'offline_access'] }])
    const issued = await app.exchange(cimdClientId, code)
    expect(issued.status, await issued.clone().text()).toBe(200)
    const { access_token } = await issued.json() as Tokens
    expect(decodeJwt(access_token)).toMatchObject({ client_id: cimdClientId, aud: api, scope: 'api offline_access' })
    const request = new Request(api, { headers: { authorization: `Bearer ${access_token}` } })
    expect(await app.authenticate(request)).toMatchObject({ client: { id: cimdClientId, scopes: ['api', 'offline_access'] } })
    await expect(app.authenticate.forScope('mcp', resource)(request)).rejects.toMatchObject({ status: 403, slug: 'insufficient-scope' })
  })

  it('keeps an MCP grant usable and renewable when the same client loses API access', async () => {
    const app = await serve({ oauth: { api: true } })
    const client = await app.register()
    const api = `${origin}/api`
    // Each person has their own consent for this client, so both grants are live before the restart.
    const grant = async (email: string, target: string) => {
      const code = await app.connect(await app.signIn(email), client, { resource: target })
      const issued = await app.exchange(client, code)
      expect(issued.status, await issued.clone().text()).toBe(200)
      return await issued.json() as Tokens
    }
    const mcpTokens = await grant('ana@example.com', resource)
    const apiTokens = await grant('root@example.com', api)
    const request = (target: string, token: Tokens) => new Request(target, { headers: { authorization: `Bearer ${token.access_token}` } })
    const apiRequest = request(api, apiTokens)
    expect(await app.authenticate(apiRequest)).toMatchObject({ client: { id: client, scopes: ['api', 'offline_access'] } })

    const after = await app.restart({ oauth: { api: false } })
    const verify = after.authenticate.forScope('mcp', resource)
    const mcpClient = { client: { id: client, scopes: ['mcp', 'offline_access'] } }
    expect(await verify(request(resource, mcpTokens))).toMatchObject(mcpClient)
    const refreshed = await after.refresh(client, mcpTokens.refresh_token!)
    expect(refreshed.status, await refreshed.clone().text()).toBe(200)
    expect(await verify(request(resource, await refreshed.json() as Tokens))).toMatchObject(mcpClient)
    await expect(after.authenticate(apiRequest)).rejects.toMatchObject({ status: 401 })
    await after.refused(await after.refresh(client, apiTokens.refresh_token!))
  })

  it('records each self-registration and binds the code, refresh and retry to the actual resource and client', async () => {
    const app = await serve()
    const cookie = await app.signIn('ana@example.com')
    const dynamic = await app.register({ client_id: phone.clientId, client_name: phone.name, scope: 'mcp', clientDiscoveryId: 'operator', metadata: { protobase_operator_client: true } })
    expect(dynamic).not.toBe(phone.clientId)
    for (const metadata of [{ scope: 'mcp openid' }, { grant_types: ['refresh_token', tokenExchangeGrant] }]) {
      const response = await app.request('/api/auth/oauth2/register', { body: { redirect_uris: [redirectUri], ...metadata }, from: null })
      expect(response.status).toBe(400)
    }
    for (const [id, source] of [[dynamic, 'dynamic'], [cimdClientId, 'cimd']] as const) {
      const code = await app.connect(cookie, id, id === dynamic ? { scope: 'mcp' } : {})
      const ambiguous = await app.request('/api/auth/oauth2/token?client_id=other', { form: { grant_type: 'authorization_code', client_id: id }, from: null })
      expect(await ambiguous.json()).toMatchObject({ error: 'invalid_request' })
      const rows = await app.pool.query('select client_discovery_id, scopes, grant_types, resource_id from oauth_client join oauth_client_resource using (client_id) where client_id = $1', [id])
      expect(rows.rows).toEqual([{ client_discovery_id: source, scopes: ['mcp', 'offline_access'], grant_types: ['authorization_code'], resource_id: resource }])
      const issued = await app.exchange(id, code)
      expect(issued.status, await issued.clone().text()).toBe(200)
      const tokens = await issued.json() as Tokens
      const refresh = () => app.refresh(id, tokens.refresh_token!)
      const rotated = await refresh()
      expect(rotated.status, await rotated.clone().text()).toBe(200)
      const next = await rotated.json() as Tokens
      for (const result of [tokens, next]) {
        expect(result).not.toHaveProperty('id_token')
        expect(decodeProtectedHeader(result.access_token).typ).toBe('at+jwt')
        expect(decodeJwt(result.access_token)).toMatchObject({ client_id: id, aud: resource, scope: 'mcp offline_access', standing: 'grant' })
      }
      expect((await app.token(proof(id, tokens.access_token, phone.clientId))).status).toBe(400)
      expect((await app.request('/api/auth/oauth2/userinfo', { headers: { authorization: `Bearer ${tokens.access_token}` } })).status).toBe(404)
      const verify = () => app.authenticate.forScope('mcp', resource)(new Request(resource, { headers: { authorization: `Bearer ${tokens.access_token}` } }))
      expect(await verify()).toMatchObject({ client: { id, scopes: ['mcp', 'offline_access'] } })
      expect((await refresh()).status).toBe(200)
      await app.pool.query('update oauth_refresh_token set resources = null where client_id = $1 and revoked is not null', [id])
      expect((await refresh()).status).toBe(400)
      await app.pool.query("update oauth_client set scopes = '[\"mcp\"]'::jsonb where client_id = $1", [id])
      await expect(Promise.resolve().then(verify)).rejects.toMatchObject({ status: 401 })
      expect((await app.refresh(id, next.refresh_token!)).status).toBe(400)
    }
    const after = await app.restart(identity)
    expect((await after.authorize(cookie, dynamic)).response.status).toBe(400)
    expect((await after.authorize(cookie, cimdClientId)).response.status).toBe(400)
  })

  it('rechecks the document before replacing the row and refuses unclassified clients even with operator metadata', async () => {
    const app = await serve()
    const cookie = await app.signIn('ana@example.com')
    const code = await app.connect(cookie, cimdClientId)
    const fetchClientMetadata = async () => Response.json({ ...cimdDocument, grant_types: ['refresh_token', tokenExchangeGrant], client_name: 'Changed' })
    const after = await app.restart({ mcp: { fetchClientMetadata } })
    expect((await after.exchange(cimdClientId, code)).status).toBe(400)
    expect((await app.pool.query('select client_discovery_id, name from oauth_client')).rows).toEqual([{ client_discovery_id: 'cimd', name: cimdDocument.client_name }])
    expect((await app.pool.query('select id from oauth_refresh_token')).rows).toEqual([])
    const updated = await app.restart({ mcp: { fetchClientMetadata: async () => Response.json({ ...cimdDocument, client_name: 'Updated' }) } })
    await updated.authorize(cookie, cimdClientId)
    expect((await app.pool.query('select client_discovery_id, name from oauth_client')).rows).toEqual([{ client_discovery_id: 'cimd', name: 'Updated' }])
    expect((await app.pool.query('select client_id from oauth_consent')).rows).toEqual([{ client_id: cimdClientId }])
    const redirects = [redirectUri, 'http://127.0.0.1:33418/another']
    const changed = await app.restart({ mcp: { fetchClientMetadata: async () => Response.json({ ...cimdDocument, redirect_uris: redirects }) } })
    await changed.authorize(cookie, cimdClientId)
    expect((await app.pool.query('select client_id from oauth_consent')).rows).toEqual([])
    expect((await changed.exchange(cimdClientId, code)).status).toBe(400)
    const fresh = await changed.connect(cookie, cimdClientId)
    await app.pool.query(`update oauth_client set client_discovery_id = null, metadata = '{"protobase_operator_client":true}'`)
    expect((await changed.exchange(cimdClientId, fresh)).status).toBe(400)
    expect((await (await app.restart(identity)).authorize(cookie, cimdClientId)).response.status).toBe(400)
  })

  it('asks again when the client adds a redirect between showing consent and Allow', async () => {
    const app = await serve()
    const cookie = await app.signIn('ana@example.com')
    const { location } = await app.authorize(cookie, cimdClientId)
    const screen = await app.resume(cookie, app.queryOf(location))
    const { url } = await screen.json() as { url: string }
    expect(url.startsWith('/-/connect?')).toBe(true)

    const added = 'http://127.0.0.1:33418/another'
    const fetchClientMetadata = async () => Response.json({ ...cimdDocument, redirect_uris: [redirectUri, added] })
    const changed = await app.restart({ mcp: { fetchClientMetadata } })
    const authorize = () => changed.authorize(cookie, cimdClientId, { redirect_uri: added })
    expect((await authorize()).location.startsWith('/-/connect?')).toBe(true)
    const stale = await changed.answer(cookie, app.queryOf(url))
    expect(await changed.consents('ana@example.com')).toEqual([])
    expect((await authorize()).location.startsWith('/-/connect?')).toBe(true)

    const retry = await stale.json() as { url: string }
    const next = await changed.request(retry.url, { cookie, headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html' } })
    const current = next.headers.get('location')!
    expect(current.startsWith('/-/connect?')).toBe(true)
    const resumed = await changed.resume(cookie, changed.queryOf(current))
    const fresh = await resumed.json() as { url: string }
    const allowed = await changed.answer(cookie, changed.queryOf(fresh.url))
    expect((await allowed.json() as { url: string }).url.startsWith(`${redirectUri}?code=`)).toBe(true)
    expect((await authorize()).location.startsWith(`${added}?code=`)).toBe(true)
  })

  // Each test has its own database. Wait for the actual lock queue rather than guessing
  // how long either request takes to reach the store.
  const hold = async ({ pool }: Awaited<ReturnType<typeof serve>>) => {
    const holder = await pool.connect()
    onTestFinished(async () => {
      await holder.query('rollback')
      holder.release()
    })
    await holder.query('begin')
    const waiting = (count: number) => expect.poll(async () => (await pool.query(`
      select count(*)::int as n from pg_stat_activity where datname = current_database()
        and cardinality(pg_blocking_pids(pid)) > 0`)).rows[0].n).toBe(count)
    return { holder, waiting }
  }

  for (const action of ['sign out everywhere', 'change password', 'ban'] as const) {
    it.each(['recovery', 'approval'])('%s commits first during ' + action, async (first) => {
      const app = await serve({ openIdProvider: true })
      const cookie = await app.signIn('ana@example.com')
      const userId = await app.userId('ana@example.com')
      const root = await app.signIn('root@example.com')
      const recover = () => {
        if (action === 'ban') return app.request('/api/auth/admin/ban-user', { cookie: root, body: { userId } })
        if (action === 'change password') return app.request('/api/auth/change-password', { cookie, body: { currentPassword: password, newPassword: password + '!' } })
        return app.request('/api/auth/revoke-sessions', { cookie, body: {} })
      }
      const client = await app.register()
      const { location, verifier } = await app.authorize(cookie, client)
      const { holder, waiting } = await hold(app)
      if (first === 'recovery') {
        // Pause after the original browser check but before the consent is visible to recovery.
        await app.pool.query(`
          create function pause_consent() returns trigger language plpgsql as $$
            begin perform pg_advisory_xact_lock(1); return new; end $$;
          create trigger pause_consent before insert on oauth_consent for each row execute function pause_consent()`)
        await holder.query('select pg_advisory_xact_lock(1)')
      } else {
        // The approval queues on the browser first. Recovery must wait behind it.
        await holder.query('select id from session where user_id = $1 for update', [userId])
      }
      const approving = app.answer(cookie, app.queryOf(location))
      await waiting(1)
      const recovery = recover()
      if (first === 'recovery') await recovery
      else await waiting(2)
      await holder.query('commit')
      const answer = await approving
      expect((await recovery).status).toBe(200)
      if (first === 'recovery') {
        // The auth library refuses a banned account before the new session is even created.
        expect(answer.status).toBe(action === 'ban' ? 403 : 400)
        expect((await app.pool.query("select id from verification where value like '%authorization_code%'")).rows).toEqual([])
      } else {
        expect(answer.status).toBe(200)
        const { url } = await answer.json() as { url: string }
        const code = new URL(url).searchParams.get('code')
        expect(code).toEqual(expect.any(String))
        const response = await app.exchange(client, { verifier, code: code! })
        expect(response.status).toBe(400)
        expect(await response.json()).toMatchObject({ error: 'invalid_request', error_description: 'session no longer exists' })
      }
      expect(await app.consents('ana@example.com')).toEqual([])
      expect((await app.pool.query('select id from session where device_name is not null')).rows).toEqual([])
    })
  }

  it('checks browser expiry after waiting for the approving session', async () => {
    const app = await serve({ openIdProvider: true })
    const cookie = await app.signIn('ana@example.com')
    const client = await app.register()
    const { location } = await app.authorize(cookie, client)
    const { holder, waiting } = await hold(app)
    await holder.query('update session set expires_at = $1 where user_id = $2', [new Date(0), await app.userId('ana@example.com')])
    const approving = app.answer(cookie, app.queryOf(location))
    await waiting(1)
    await holder.query('commit')
    expect((await approving).status).toBe(400)
    expect(await app.consents('ana@example.com')).toEqual([])
    expect((await app.pool.query('select id from session where device_name is not null')).rows).toEqual([])
  })

  it('does not renew a connection that expires while waiting on an unchanged row', async () => {
    const app = await serve({ openIdProvider: true })
    const { clientId, tokens } = await app.grant()
    const sid = decodeJwt(tokens.access_token).sid
    const call = () => app.authenticate.forScope('mcp', resource)(new Request(resource, { headers: { authorization: `Bearer ${tokens.access_token}` } }))
    const { holder, waiting } = await hold(app)
    const lock = () => holder.query('select id from session where id = $1 for update', [sid])
    // A new connection is not due. Its requests do not need the row lock.
    await lock()
    expect(await call()).toMatchObject({ client: { id: clientId } })
    await holder.query('commit')

    await app.pool.query("update session set expires_at = clock_timestamp() + interval '1 second' where id = $1", [sid])
    await holder.query('begin')
    await lock()
    const inFlight = call()
    await waiting(1)
    // Let the deadline pass without writing the row. An UPDATE that tested expiry before
    // waiting would have no new row version to make it recheck the predicate.
    await holder.query('select pg_sleep_until(expires_at) from session where id = $1', [sid])
    await holder.query('commit')
    await inFlight
    expect((await app.pool.query('select expires_at <= clock_timestamp() as expired from session where id = $1', [sid])).rows).toEqual([{ expired: true }])
    await expect(call()).rejects.toMatchObject({ status: 401 })
  })

  it('refuses redemption if the pending session expires while the exchange waits for its lock', async () => {
    const app = await serve({ openIdProvider: true })
    const cookie = await app.signIn('ana@example.com')
    const client = await app.register()
    const first = await app.exchange(client, await app.connect(cookie, client))
    expect(first.status).toBe(200)
    const { access_token } = await first.json() as Tokens
    const code = await app.connect(cookie, client)
    const { holder, waiting } = await hold(app)
    const { rows } = await holder.query('select id from session where device_name is not null and id <> $1 for update', [decodeJwt(access_token).sid])
    const pending = rows[0].id
    const exchanging = app.exchange(client, code)
    await waiting(1)
    await holder.query('update session set expires_at = clock_timestamp() where id = $1', [pending])
    // The exchange compares clocks in milliseconds, so it gets the lock once the deadline is clearly past.
    await holder.query('select pg_sleep(0.1)')
    await holder.query('commit')
    await app.refused(await exchanging)
    expect((await app.pool.query('select id from session where id = $1 and expires_at > clock_timestamp()', [pending])).rows).toEqual([])
    const request = new Request(resource, { headers: { authorization: `Bearer ${access_token}` } })
    expect(await app.authenticate.forScope('mcp', resource)(request)).toMatchObject({ client: { id: client } })
  })

  it('keeps one session across simultaneous approvals and ends it on a password change', async () => {
    const tool = defineTool({
      name: 'list_resources', description: 'Identify the connection', parameters: { type: 'object' },
      run: async (_, { session }) => session.client?.consentId ?? 'missing',
    })
    const app = await serve({ openIdProvider: true, mcp: { connectPageSection: 'choices' } }, {
      functions: { choices: () => new Response() }, admin: { mcp: { tools: [tool] } },
    })
    const cookie = await app.signIn('ana@example.com')
    const client = await app.register()
    const screen = async () => {
      const { location, verifier } = await app.authorize(cookie, client, { connect_page_section: 'other' })
      const { url } = await (await app.resume(cookie, app.queryOf(location))).json() as { url: string }
      const signed = app.queryOf(url)
      const params = new URLSearchParams(signed)
      expect(params.getAll('connect_page_section')).toEqual(['choices'])
      expect(params.getAll('ba_param')).toContain('connect_page_section')
      return { signed, verifier }
    }
    const screens = [await screen(), await screen()]
    const answers = await Promise.all(screens.map(({ signed }) => app.answer(cookie, signed)))
    const approvals = await Promise.all(answers.map(async (answer) => {
      expect(answer.status).toBe(200)
      return await answer.json() as { url: string; consent_id: string }
    }))
    expect(approvals.map((approval) => approval.consent_id)).toEqual([expect.any(String), expect.any(String)])
    expect(approvals[0]!.consent_id).not.toBe(approvals[1]!.consent_id)
    const exchanges = await Promise.all(approvals.map(async ({ url }, index) => {
      const code = new URL(url).searchParams.get('code')!
      return app.exchange(client, { code, verifier: screens[index]!.verifier })
    }))
    expect(exchanges.map((response) => response.status).sort()).toEqual([200, 400])
    const winner = exchanges.findIndex((response) => response.ok)
    const tokens = await exchanges[winner]!.json() as Tokens
    expect(decodeJwt(tokens.access_token).consent_id).toBe(approvals[winner]!.consent_id)
    const rpc = (method: string, params = {}) => app.request('/api/mcp', {
      body: { jsonrpc: '2.0', id: 1, method, params },
      headers: { host: new URL(resource).host, accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25', authorization: `Bearer ${tokens.access_token}` },
    })
    const listed = await resultOf(await rpc('tools/list'))
    expect((listed.tools as { name: string }[]).map(({ name }) => name)).toEqual(['list_resources'])
    const own = await resultOf(await rpc('tools/call', { name: 'list_resources', arguments: {} }))
    expect(own.content).toEqual([{ type: 'text', text: approvals[winner]!.consent_id }])
    expect(await (await rpc('tools/call', { name: 'get_record', arguments: {} })).text()).toContain('Tool get_record not found')
    const devices = async () => (await app.pool.query('select id from session where device_name = $1', ['Test Client'])).rows
    expect(await devices()).toEqual([{ id: decodeJwt(tokens.access_token).sid }])
    const call = () => app.authenticate.forScope('mcp', resource)(new Request(resource, { headers: { authorization: `Bearer ${tokens.access_token}` } }))
    expect(await call()).toMatchObject({ client: { id: client } })
    const changed = await app.request('/api/auth/change-password', { cookie, body: { currentPassword: password, newPassword: password + '!' } })
    expect(changed.status).toBe(200)
    expect(await devices()).toEqual([])
    await expect(call()).rejects.toMatchObject({ status: 401 })
    await app.refused(await app.refresh(client, tokens.refresh_token!))
  })

  it('queues logout once per origin recorded for the connection being replaced or ended', async () => {
    const app = await serve({ openIdProvider: { audiences: ['https://*.example.app'] } })
    await app.pool.query(modulesSql({ jobs: logoutJobsInput(storeNames(app.auth)) }))
    const { cookie, clientId, tokens } = await app.grant()
    const context = await app.auth.$context
    const subject = await app.userId('ana@example.com')
    const browser = await (await app.request('/api/auth/get-session', { cookie })).json() as { session: { id: string } }
    await recordAudience(context, browser.session.id, { audience: 'https://browser.example.app', subject })
    const jobs = async () => (await app.pool.query<{ data: LogoutDelivery }>(`select data from jobs.job where name = $1 order by data->>'audience'`, [logoutDeliveryJobName])).rows.map(({ data }) => data)
    // MCP cannot exchange tokens for ID tokens. Seed the trigger's inputs through the same
    // registration as an exchange, keeping the browser's origin on its own session.
    const reached = async (id: string, audience: string) => {
      await recordAudience(context, id, { audience, subject })
      await recordAudience(context, id, { audience, subject })
      return { audience, sub: subject, sid: await sessionSid(audience, id) }
    }
    const replaced = await reached(decodeJwt(tokens.access_token).sid as string, 'https://one.example.app')
    const reconnect = async () => {
      const response = await app.exchange(clientId, await app.connect(cookie, clientId))
      expect(response.status, await response.clone().text()).toBe(200)
      return decodeJwt((await response.json() as Tokens).access_token).sid as string
    }
    const id = await reconnect()
    expect(await jobs()).toEqual([replaced])
    const ended = await reached(id, 'https://two.example.app')
    const end = () => app.request('/api/auth/account/end-session', { cookie, body: { id } })
    expect((await end()).status).toBe(200)
    expect((await end()).status).toBe(200)
    expect(await jobs()).toEqual([replaced, ended])
    const unused = await reconnect()
    expect((await app.request('/api/auth/account/connected-apps/disconnect', { cookie, body: { clientId } })).status).toBe(200)
    expect((await app.pool.query('select id from session where id = $1', [unused])).rows).toEqual([])
    expect(await jobs()).toEqual([replaced, ended])
    expect((await app.pool.query('select session_id, audience from session_audience')).rows).toEqual([{ session_id: browser.session.id, audience: 'https://browser.example.app' }])
    const other = await app.signIn('ana@example.com')
    expect((await app.request('/api/auth/account/end-session', { cookie: other, body: { id: browser.session.id } })).status).toBe(200)
    const audience = 'https://browser.example.app'
    expect(await jobs()).toEqual([{ audience, sub: subject, sid: await sessionSid(audience, browser.session.id) }, replaced, ended])
  })

  it('keeps operator writes separate from concurrent declared discovery and exchanges only a live OpenID grant', async () => {
    const app = await serve(identity)
    const cookie = await app.signIn('ana@example.com')
    const root = await app.signIn('root@example.com')
    const [registered, code] = await Promise.all([
      app.request('/api/auth/openid-provider/clients', { cookie: root, body: { name: 'Web', type: 'confidential', redirectUris: ['https://www.example.org/cb'] } }),
      app.connect(cookie, phone.clientId, { scope: 'openid email profile offline_access' }),
    ])
    expect(registered.status, await registered.clone().text()).toBe(200)
    const { clientId } = await registered.json() as { clientId: string }
    expect((await app.pool.query('select client_id, client_discovery_id from oauth_client order by client_discovery_id')).rows).toEqual([
      { client_id: phone.clientId, client_discovery_id: 'app-config' }, { client_id: clientId, client_discovery_id: 'operator' },
    ])
    expect((await app.pool.query('select * from oauth_client_resource')).rows).toEqual([])
    const issued = await app.exchange(phone.clientId, code)
    expect(issued.status, await issued.clone().text()).toBe(200)
    const tokens = await issued.json() as Tokens & { id_token: string }
    expect(decodeJwt(tokens.id_token).aud).toBe(phone.clientId)
    const renewed = await app.refresh(phone.clientId, tokens.refresh_token!)
    expect(renewed.status, await renewed.clone().text()).toBe(200)
    const renewedTokens = await renewed.json() as Tokens & { id_token: string }
    expect(decodeJwt(renewedTokens.id_token).aud).toBe(phone.clientId)
    const exchange = () => app.token(proof(phone.clientId, tokens.access_token, clientId))
    const exchanged = await exchange()
    expect(exchanged.status, await exchanged.clone().text()).toBe(200)
    expect(decodeJwt((await exchanged.json() as Tokens).access_token).aud).toBe(clientId)
    const narrow = await app.exchange(phone.clientId, await app.connect(cookie, phone.clientId, { scope: 'email' }))
    const email = await narrow.json() as Tokens
    expect(email.scope).toBe('email')
    expect(await (await app.token(proof(phone.clientId, email.access_token, clientId))).json()).toMatchObject({ error: 'invalid_grant' })
    await app.pool.query("update oauth_client set client_discovery_id = null where client_id = $1", [clientId])
    expect(await (await exchange()).json()).toMatchObject({ error: 'invalid_target' })
    const limited = await app.restart({ mcp: undefined, openIdProvider: { clients: [{ ...phone, exchange: false }] } })
    expect((await limited.refresh(phone.clientId, renewedTokens.refresh_token!)).status).toBe(400)
    expect((await limited.token(proof(phone.clientId, tokens.access_token, 'https://site.example.app'))).status).toBe(400)
  })
})
