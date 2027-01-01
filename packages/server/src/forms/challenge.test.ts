import { solveChallenge } from 'altcha-lib'
import { deriveKey } from 'altcha-lib/algorithms/web/sha'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { memorySingleUse } from '../limits/testing/memory-single-use'
import { createFormChallenges } from './challenge'

const difficulty = { min: 1, max: 20 }
const solve = async (challenge: Awaited<ReturnType<ReturnType<typeof createFormChallenges>['issue']>>) => ({ challenge, solution: (await solveChallenge({ challenge, deriveKey }))! })

describe('createFormChallenges', () => {
  it('verifies a solved challenge once, for the form it was made for', async () => {
    const challenges = createFormChallenges('secret', memorySingleUse(), { difficulty })
    const proof = await solve(await challenges.issue('contact'))
    expect(await challenges.verify('contact', proof)).toBe('ok')
    expect(await challenges.verify('contact', proof)).toBe('replayed')
  })

  it('refuses on one instance a challenge another instance took', async () => {
    const used = memorySingleUse()
    const [one, other] = [createFormChallenges('secret', used, { difficulty }), createFormChallenges('secret', used, { difficulty })]
    const proof = await solve(await one.issue('contact'))
    expect(await one.verify('contact', proof)).toBe('ok')
    expect(await other.verify('contact', proof)).toBe('replayed')
  })

  it('refuses a challenge made for another form, or signed with another secret', async () => {
    const challenges = createFormChallenges('secret', memorySingleUse(), { difficulty })
    expect(await challenges.verify('newsletter', await solve(await challenges.issue('contact')))).toBe('invalid')
    const other = createFormChallenges('other secret', memorySingleUse(), { difficulty })
    expect(await challenges.verify('contact', await solve(await other.issue('contact')))).toBe('invalid')
  })

  it('refuses a tampered challenge, a wrong solution and something that is no proof', async () => {
    const challenges = createFormChallenges('secret', memorySingleUse(), { difficulty })
    const proof = await solve(await challenges.issue('contact'))
    const easier = { ...proof, challenge: { ...proof.challenge, parameters: { ...proof.challenge.parameters, keyPrefix: '00' } } }
    expect(await challenges.verify('contact', easier)).toBe('invalid')
    expect(await challenges.verify('contact', { ...proof, solution: { ...proof.solution, derivedKey: '00'.repeat(32) } })).toBe('invalid')
    for (const junk of [undefined, null, 'proof', {}, { challenge: proof.challenge }]) expect(await challenges.verify('contact', junk)).toBe('invalid')
    expect(await challenges.verify('contact', proof)).toBe('ok')
  })

  it('refuses a challenge five minutes after it was made', async () => {
    const issuedAt = Date.now() - 5 * 60 * 1000 - 1000
    const challenges = createFormChallenges('secret', memorySingleUse(), { difficulty, now: () => issuedAt })
    expect(await challenges.verify('contact', await solve(await challenges.issue('contact')))).toBe('expired')
  })

  it('takes a challenge until the moment it expires, and calls it expired, not used, from then on', async () => {
    const challenges = createFormChallenges('secret', memorySingleUse(), { difficulty })
    const [first, second] = [await solve(await challenges.issue('contact')), await solve(await challenges.issue('contact'))]
    const at = (proof: typeof first, offset: number) => {
      vi.setSystemTime(proof.challenge.parameters.expiresAt! * 1000 + offset)
      return challenges.verify('contact', proof)
    }
    vi.useFakeTimers({ toFake: ['Date'] })
    onTestFinished(() => void vi.useRealTimers())
    expect(await at(first, -1)).toBe('ok')
    expect(await at(first, 0)).toBe('expired')
    expect(await at(second, 0)).toBe('expired')
    expect(await at(second, 1)).toBe('expired')
  })

  it('makes the browser count to a number in the range', async () => {
    const challenges = createFormChallenges('secret', memorySingleUse(), { difficulty: { min: 30, max: 40 } })
    const { solution } = await solve(await challenges.issue('contact'))
    expect(solution.counter).toBeGreaterThanOrEqual(30)
    expect(solution.counter).toBeLessThanOrEqual(40)
  })
})
