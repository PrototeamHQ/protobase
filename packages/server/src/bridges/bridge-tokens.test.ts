import { describe, expect, it } from 'vitest'
import { memorySingleUse } from '../limits/testing/memory-single-use'
import { bridgeTokens, openWithinMs } from './bridge-tokens'

const grant = { caller: { user: { id: 'u1', roles: ['sales'] }, tenant: 7, organization: { id: 7 } }, target: 'db', host: '10.0.0.5', port: 5432, expiresAt: 3_600_000 }

const clock = () => {
  let at = 0
  return { now: () => at, pass: (ms: number) => void (at += ms) }
}

describe('bridgeTokens', () => {
  it('gives a token’s grant back once, to another process sharing the keys too', async () => {
    const { now } = clock()
    const used = memorySingleUse(now)
    const { token } = await bridgeTokens({ now }).issue(used, grant)
    expect(await bridgeTokens({ now }).take(used, token)).toEqual(grant)
    expect(await bridgeTokens({ now }).take(used, token)).toBeUndefined()
  })

  it('keeps only what the caller check compares of the caller', async () => {
    const { now } = clock()
    const used = memorySingleUse(now)
    const tokens = bridgeTokens({ now })
    const caller = { user: { id: 'u1', roles: ['sales'] }, organization: { id: 7, role: 'admin' as const }, memberships: async () => [], signIn: { staff: false } }
    const { token } = await tokens.issue(used, { ...grant, caller })
    expect(await tokens.take(used, token)).toEqual({ ...grant, caller: { user: { id: 'u1', roles: ['sales'] }, organization: { id: 7 } } })
  })

  it('opens nothing once the token’s opening window passed', async () => {
    const { now, pass } = clock()
    const used = memorySingleUse(now)
    const tokens = bridgeTokens({ now })
    const { token, openBy } = await tokens.issue(used, grant)
    expect(openBy).toBe(openWithinMs)
    pass(openWithinMs)
    expect(await tokens.take(used, token)).toBeUndefined()
  })

  it('knows no token it did not issue', async () => {
    expect(await bridgeTokens().take(memorySingleUse(), 'made-up')).toBeUndefined()
  })
})
