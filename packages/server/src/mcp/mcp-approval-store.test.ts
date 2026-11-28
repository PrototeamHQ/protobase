import { createRequestStateCodec, type ServerContext } from '@modelcontextprotocol/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memorySingleUse } from '../limits/testing/memory-single-use'
import { approvalLifetime, approvalStore, mcpApprovals } from './mcp-approval-store'

const key = new Uint8Array(32).fill(7)
const scope = 'a'.repeat(64)
const call = 'b'.repeat(64)
const other = 'c'.repeat(64)
const start = Date.UTC(2026, 9, 25, 12)

// A state signed with `signingKey` around any payload, as a client holding the key could make.
const signed = (payload: unknown, signingKey: Uint8Array | string = key) => createRequestStateCodec({ key: signingKey }).mint(payload)
const decoded = (state: string) => JSON.parse(Buffer.from(state.split('.')[1]!, 'base64url').toString('utf8'))

beforeEach(() => vi.useFakeTimers({ now: start }))
afterEach(() => vi.useRealTimers())

describe('approvalStore', () => {
  it('takes back its own state for the same call once', async () => {
    const store = approvalStore({ key, used: memorySingleUse() })
    const { state, nonce } = await store.ask(scope, call)
    expect(await store.check(scope, call, state)).toBe(nonce)
    expect(await store.check(scope, call, state)).toBeUndefined()
  })

  it('gives one of two checks of one state at once its nonce', async () => {
    const store = approvalStore({ key, used: memorySingleUse() })
    const { state } = await store.ask(scope, call)
    const results = await Promise.all([store.check(scope, call, state), store.check(scope, call, state)])
    expect(results.filter(Boolean)).toHaveLength(1)
  })

  it('refuses a state for another call, and uses it up', async () => {
    const store = approvalStore({ key, used: memorySingleUse() })
    const { state } = await store.ask(scope, call)
    expect(await store.check(scope, other, state)).toBeUndefined()
    expect(await store.check(scope, call, state)).toBeUndefined()
  })

  it('refuses a state in another scope, which leaves it to its own', async () => {
    const store = approvalStore({ key, used: memorySingleUse() })
    const { state, nonce } = await store.ask(scope, call)
    expect(await store.check(other, call, state)).toBeUndefined()
    expect(await store.check(scope, call, state)).toBe(nonce)
  })

  it('lasts 10 minutes: taken a second before, refused at the instant', async () => {
    const store = approvalStore({ key, used: memorySingleUse() })
    const first = await store.ask(scope, call)
    const second = await store.ask(scope, call)
    expect(decoded(first.state).p.expiresAt - start).toBe(approvalLifetime)
    expect(approvalLifetime).toBe(600_000)
    vi.setSystemTime(start + approvalLifetime - 1000)
    expect(await store.check(scope, call, first.state)).toBe(first.nonce)
    vi.setSystemTime(start + approvalLifetime)
    expect(await store.check(scope, call, second.state)).toBeUndefined()
  })

  it('takes a state another store with its key and claims minted, as on another instance, and refuses one of another key', async () => {
    const used = memorySingleUse()
    const elsewhere = await approvalStore({ key: new Uint8Array(32).fill(9), used }).ask(scope, call)
    const sameKey = await approvalStore({ key, used }).ask(scope, call)
    const store = approvalStore({ key, used })
    expect(await store.check(scope, call, elsewhere.state)).toBeUndefined()
    expect(await store.check(scope, call, sameKey.state)).toBe(sameKey.nonce)
    expect(await approvalStore({ key, used }).check(scope, call, sameKey.state)).toBeUndefined()
  })

  it('refuses malformed and forged states without throwing', async () => {
    const store = approvalStore({ key, used: memorySingleUse() })
    const { state, nonce } = await store.ask(scope, call)
    const [prefix, body, mac] = state.split('.') as [string, string, string]
    const flip = (text: string, at: number) => `${text.slice(0, at)}${text[at] === 'A' ? 'B' : 'A'}${text.slice(at + 1)}`
    const payload = { purpose: 'mcp.approve', nonce, call, expiresAt: start + approvalLifetime }
    const forged = [
      '', 'v1.', 'v1..', state.slice(0, -5), `${prefix}.${flip(body, 5)}.${mac}`, `${prefix}.${body}.${flip(mac, 5)}`,
      await signed(payload, new Uint8Array(32).fill(1)), await signed(payload, 'x'.repeat(32)), `v1.${body}.`, 'x'.repeat(1_000_000),
    ]
    for (const bad of [...forged, { state }, [state], 1, null]) expect(await store.check(scope, call, bad)).toBeUndefined()
    expect(await store.check(scope, call, state)).toBe(nonce)
  })

  it('refuses a state signed with its own key whose payload is not a whole approval', async () => {
    const store = approvalStore({ key, used: memorySingleUse() })
    const { nonce } = await store.ask(scope, call)
    const whole = { purpose: 'mcp.approve', nonce, scope, call, expiresAt: start + approvalLifetime }
    const { expiresAt: _expiry, ...noExpiry } = whole
    const { nonce: _nonce, ...noNonce } = whole
    const { scope: _scope, ...noScope } = whole
    const { call: _call, ...noCall } = whole
    for (const payload of [noExpiry, noNonce, noScope, noCall, { ...whole, expiresAt: String(whole.expiresAt) }, { ...whole, call: null }, { ...whole, scope: other }, { ...whole, purpose: 'other' }, 'text', [whole], null]) {
      expect(await store.check(scope, call, await signed(payload))).toBeUndefined()
    }
  })

  it('refuses a state its key signs for another call with a nonce already claimed', async () => {
    const store = approvalStore({ key, used: memorySingleUse() })
    const { state, nonce } = await store.ask(scope, call)
    expect(await store.check(scope, call, state)).toBe(nonce)
    const later = await signed({ purpose: 'mcp.approve', nonce, scope, call: other, expiresAt: start + approvalLifetime })
    expect(await store.check(scope, other, later)).toBeUndefined()
  })

  it('puts in the state only the purpose, nonce, scope and call hashes and expiry', async () => {
    const { state, nonce } = await approvalStore({ key, used: memorySingleUse() }).ask(scope, call)
    const { p } = decoded(state)
    expect(p).toEqual({ purpose: 'mcp.approve', nonce, scope, call, expiresAt: start + approvalLifetime })
    expect(state).not.toContain(Buffer.from(key).toString('base64url'))
  })

  it('counts a state the codec throws on as not counting', async () => {
    const store = approvalStore({ key, used: memorySingleUse() })
    const { state } = await store.ask(scope, call)
    const verify = vi.spyOn(Object.getPrototypeOf(crypto.subtle), 'verify').mockRejectedValueOnce(new Error('broken'))
    expect(await store.check(scope, call, state)).toBeUndefined()
    verify.mockRestore()
  })

  it('keeps nothing when it asks, so any number of approvals may wait', async () => {
    const used = memorySingleUse()
    const claim = vi.spyOn(used, 'claim')
    const store = approvalStore({ key, used })
    const asked = await Promise.all(Array.from({ length: 100 }, () => store.ask(scope, call)))
    expect(claim).not.toHaveBeenCalled()
    expect(await store.check(scope, call, asked[0]!.state)).toBe(asked[0]!.nonce)
    expect(claim).toHaveBeenCalledWith(`mcp.approve|${asked[0]!.nonce}`, start + approvalLifetime)
  })

  it('claims nothing for a state of another scope or one that expired', async () => {
    const used = memorySingleUse()
    const claim = vi.spyOn(used, 'claim')
    const store = approvalStore({ key, used })
    const { state } = await store.ask(scope, call)
    expect(await store.check(other, call, state)).toBeUndefined()
    vi.setSystemTime(start + approvalLifetime)
    expect(await store.check(scope, call, state)).toBeUndefined()
    expect(claim).not.toHaveBeenCalled()
  })
})

describe('mcpApprovals', () => {
  const secret = async () => 'test-secret-test-secret-test-secret-1234'

  it('signs with a key derived from the app secret, so another instance with it takes the state once', async () => {
    const used = memorySingleUse()
    const [first, second] = [mcpApprovals({ secret, used }), mcpApprovals({ secret, used })]
    const { state, nonce } = await first.ask(scope, call)
    expect(await second.check(scope, call, state)).toBe(nonce)
    expect(await first.check(scope, call, state)).toBeUndefined()
    await expect(createRequestStateCodec({ key }).verify(state, undefined as unknown as ServerContext)).rejects.toThrow('mac')
  })

  it('reads the secret again after a failed read, and keeps it once read', async () => {
    const reads = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('no secret')).mockImplementation(secret)
    const approvals = mcpApprovals({ secret: reads, used: memorySingleUse() })
    await expect(approvals.ask(scope, call)).rejects.toThrow('no secret')
    const { state, nonce } = await approvals.ask(scope, call)
    expect(await approvals.check(scope, call, state)).toBe(nonce)
    expect(reads).toHaveBeenCalledTimes(2)
  })

  it('refuses a state an app with another secret signed', async () => {
    const used = memorySingleUse()
    const { state } = await mcpApprovals({ secret: async () => 'another-secret-another-secret-another-1', used }).ask(scope, call)
    expect(await mcpApprovals({ secret, used }).check(scope, call, state)).toBeUndefined()
  })
})
