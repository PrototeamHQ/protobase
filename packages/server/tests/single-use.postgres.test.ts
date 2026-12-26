import { createServer, type AddressInfo, type Socket } from 'node:net'
import { base64url, calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { Kysely, PostgresDialect } from 'kysely'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { betterAuthAuthenticator } from '../src/better-auth/authenticator'
import { tcpBridge } from '../src/bridges/tcp-bridge'
import type { FunctionContext } from '../src/functions/define-function'
import { createSingleUse } from '../src/limits/single-use'
import { mcpApprovals } from '../src/mcp/mcp-approval-store'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../../test-support/postgres-database'

// Two processes serving one app on one database: each instance here has a pool of its own, as each process would, and
// what one issues the other takes, once, through the limits schema's single-use table.
vi.setConfig({ testTimeout: 60_000 })

const ready = await postgresTemplateReady('auth')

// The database of one serving process: a pool of its own on `store`.
const processDb = (store: PostgresDatabase) => new Kysely<any>({ dialect: new PostgresDialect({ pool: store.pool({ max: 5 }) }) })

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

describe.runIf(ready)('the single-use keys of two instances on one database', () => {
  it('take an MCP approval asked for on one on the other, then refuse it on both', async () => {
    const store = await openPostgresDatabase('auth')
    const secret = async () => 'test-secret-test-secret-test-secret-1234'
    const [a, b] = [0, 1].map(() => mcpApprovals({ secret, used: createSingleUse()(processDb(store)) })) as [ReturnType<typeof mcpApprovals>, ReturnType<typeof mcpApprovals>]
    const [scope, call] = ['a'.repeat(64), 'b'.repeat(64)]
    const { state, nonce } = await a.ask(scope, call)
    expect(await b.check(scope, call, state)).toBe(nonce)
    expect(await b.check(scope, call, state)).toBeUndefined()
    expect(await a.check(scope, call, state)).toBeUndefined()
  })

  it('give one of two checks of an approval sent to both at once its nonce', async () => {
    const store = await openPostgresDatabase('auth')
    const secret = async () => 'test-secret-test-secret-test-secret-1234'
    const [a, b] = [0, 1].map(() => mcpApprovals({ secret, used: createSingleUse()(processDb(store)) })) as [ReturnType<typeof mcpApprovals>, ReturnType<typeof mcpApprovals>]
    const [scope, call] = ['a'.repeat(64), 'b'.repeat(64)]
    const { state } = await a.ask(scope, call)
    const answers = await Promise.all(Array.from({ length: 10 }, (_, at) => (at % 2 === 0 ? a : b).check(scope, call, state)))
    expect(answers.filter(Boolean)).toHaveLength(1)
  })

  it('refuse a claim that passed its expiry check just before the expiry, after another instance pruned', async () => {
    const store = await openPostgresDatabase('auth')
    const expiresAt = Date.now() + 1000
    expect(await createSingleUse()(processDb(store)).claim('mcp.approve|n', expiresAt)).toBe(true)
    // Another instance, a minute past the expiry, prunes; the row stays, as it expired less than 10 minutes before.
    expect(await createSingleUse({ now: () => expiresAt + 60_000 })(processDb(store)).claim('mcp.approve|other', expiresAt + 120_000)).toBe(true)
    // A claim whose caller checked the expiry just before it, then stalled, still meets the row.
    expect(await createSingleUse({ now: () => expiresAt - 1 })(processDb(store)).claim('mcp.approve|n', expiresAt)).toBe(false)
  })

  it('open a bridge whose token one issued on the other, once', async () => {
    const store = await openPostgresDatabase('auth')
    const connections: Socket[] = []
    const target = createServer((socket) => void connections.push(socket))
    await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve))
    cleanups.push(() => (connections.forEach((socket) => socket.destroy()), target.close()))
    const port = (target.address() as AddressInfo).port
    const rule = () => ({ host: '127.0.0.1', port })
    const accepted = vi.fn(() => new Response(null, { status: 200 }))
    const instance = () => {
      const db = processDb(store)
      const context = { db, session: { user: { id: 'ann', roles: ['mechanic'] } }, acceptWebSocket: accepted } as unknown as FunctionContext
      return { bridge: tcpBridge({ target: rule }), context }
    }
    const [a, b] = [instance(), instance()]
    const issued = await a.bridge(new Request('http://shop.test/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ target: 'stand' }) }), a.context)
    expect(issued.status).toBe(201)
    const { token } = (await issued.json()) as { token: string }
    const upgrade = () => new Request(`http://shop.test/?token=${token}`, { headers: { upgrade: 'websocket' } })
    expect((await b.bridge(upgrade(), b.context)).status).toBe(200)
    expect(accepted).toHaveBeenCalledOnce()
    await expect(Promise.resolve().then(() => b.bridge(upgrade(), b.context))).rejects.toMatchObject({ status: 404 })
    await expect(Promise.resolve().then(() => a.bridge(upgrade(), a.context))).rejects.toMatchObject({ status: 404 })
  })

  it('refuse on one a DPoP proof the other took, with a JWKS URL alone', async () => {
    const store = await openPostgresDatabase('auth')
    const issuer = 'https://admin.example.com'
    const resource = `${issuer}/api/mcp`
    const appKeys = await generateKeyPair('EdDSA')
    const appJwk = { ...(await exportJWK(appKeys.publicKey)), alg: 'EdDSA', kid: 'app' }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ keys: [appJwk] }))
    cleanups.push(() => vi.restoreAllMocks())
    const dpopKeys = await generateKeyPair('ES256')
    const dpopJwk = await exportJWK(dpopKeys.publicKey)
    const token = await new SignJWT({ standing: 'grant', permissions: ['mcp'], role: 'sales', client_id: 'assistant', azp: 'assistant', scope: 'mcp', cnf: { jkt: await calculateJwkThumbprint(dpopJwk) } })
      .setProtectedHeader({ alg: 'EdDSA', kid: 'app', typ: 'at+jwt' })
      .setSubject('ana')
      .setIssuer(issuer)
      .setAudience(resource)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(appKeys.privateKey)
    const ath = base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))))
    const proof = await new SignJWT({ htm: 'POST', htu: resource, jti: crypto.randomUUID(), ath }).setProtectedHeader({ alg: 'ES256', typ: 'dpop+jwt', jwk: dpopJwk }).setIssuedAt().sign(dpopKeys.privateKey)
    const request = () => new Request(resource, { method: 'POST', headers: { authorization: `DPoP ${token}`, dpop: proof } })
    const [a, b] = [0, 1].map(() => betterAuthAuthenticator({ jwksUrl: `${issuer}/api/auth/jwks`, issuer, db: processDb(store) }).forPermission('mcp', resource))
    expect(await a!(request())).toMatchObject({ user: { id: 'ana' } })
    await expect(Promise.resolve().then(() => b!(request()))).rejects.toMatchObject({ status: 401 })
    await expect(Promise.resolve().then(() => a!(request()))).rejects.toMatchObject({ status: 401 })
  })
})
