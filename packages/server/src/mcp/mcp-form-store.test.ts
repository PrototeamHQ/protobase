import { describe, expect, it } from 'vitest'
import type { JsonValue } from '@protobase/schema'
import { memorySingleUse } from '../limits/testing/memory-single-use'
import { approvalStore } from './mcp-approval-store'

const key = new Uint8Array(32).fill(7)
const scope = 'a'.repeat(64)
const call = 'b'.repeat(64)
const pending = { state: { step: 1, data: 'private' } }

describe('MCP form state', () => {
  it('keeps state sealed, separate from approvals and usable on one instance once', async () => {
    const used = memorySingleUse()
    const first = approvalStore({ key, used })
    const second = approvalStore({ key, used })
    const other = approvalStore({ key: new Uint8Array(32).fill(1), used })
    const { state, nonce } = await first.forms.ask(scope, call, pending)
    expect(state).not.toContain('private')
    expect(await first.check(scope, call, state)).toBeUndefined()
    expect(await other.forms.check(scope, call, state)).toBeUndefined()
    expect(await first.forms.check(scope, call, (await first.ask(scope, call)).state)).toBeUndefined()
    const answers = await Promise.all([first, second].map((store) => store.forms.check(scope, call, state)))
    expect(answers.filter(Boolean)).toEqual([{ ...pending, nonce, scope, call, expiresAt: expect.any(Number) }])
    expect(await first.forms.check(scope, call, state)).toBeUndefined()
  })

  it('expires at ten minutes', async () => {
    let time = 0
    const now = () => time
    const { forms } = approvalStore({ key, now, used: memorySingleUse(now) })
    const first = await forms.ask(scope, call, pending)
    const second = await forms.ask(scope, call, pending)
    time = 599_999
    const recovered = await forms.check(scope, call, first.state)
    expect(recovered?.nonce).toBe(first.nonce)
    const approval = await forms.ask(scope, call, { answer: { ...pending, action: 'accept' }, expiresAt: recovered!.expiresAt })
    time = 600_000
    expect(await forms.check(scope, call, second.state)).toBeUndefined()
    expect(await forms.check(scope, call, approval.state)).toBeUndefined()
  })

  it('bounds JSON in UTF-8 bytes before sealing and bounds the echoed state before opening', async () => {
    const { forms } = approvalStore({ key, used: memorySingleUse() })
    const limit = 'é'.repeat(8191)
    const { state, nonce } = await forms.ask(scope, call, { state: limit })
    await expect(forms.ask(scope, call, { state: limit + 'x' })).rejects.toThrow('16384 bytes')
    await expect(forms.ask(scope, call, { state: [NaN] })).rejects.toThrow('JSON')
    expect(await forms.check(scope, call, 'form.' + '0'.repeat(100_000))).toBeUndefined()
    expect(await forms.check(scope, call, state)).toMatchObject({ nonce, state: limit })
  })

  it('carries the full state and answer through approval without counting the envelope against either limit', async () => {
    const { forms } = approvalStore({ key, used: memorySingleUse() })
    const content = { name: 'a'.repeat(16_384 - JSON.stringify({ name: '' }).length) }
    let state: JsonValue = 'a'.repeat(16_384 - 32 * 2 - 2)
    for (let i = 0; i < 32; i++) state = [state]
    expect(JSON.stringify(state).length).toBe(16_384)
    const asked = await forms.ask(scope, call, { state })
    const opened = await forms.check(scope, call, asked.state)
    const answer = { state, action: 'accept' as const, content }
    const approval = await forms.ask(scope, call, { answer, expiresAt: opened!.expiresAt })
    expect(await forms.check(scope, call, approval.state)).toMatchObject({ answer })
  })
})
