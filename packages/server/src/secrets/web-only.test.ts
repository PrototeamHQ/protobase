import { solveChallenge } from 'altcha-lib'
import { deriveKey as deriveProofKey } from 'altcha-lib/algorithms/web/sha'
import { expect, it, vi } from 'vitest'
import { invitationToken, verifyInvitationToken } from '../better-auth/invitations/invitation-token'
import { createSigner } from '../files/signer'
import { createFormChallenges } from '../forms/challenge'
import { memorySingleUse } from '../limits/testing/memory-single-use'
import { mailFeedbackSecret } from '../mail/feedback/feedback-signing'
import { readUnsubscribeToken, signUnsubscribeToken, unsubscribeKey } from '../mail/unsubscribe/unsubscribe-token'
import { joinKey, joinKeySession } from '../relay/join-key'

// What the server signs and checks with runs where there is no Node API: no `Buffer` and no `node:crypto`.
vi.mock('node:crypto', () => {
  throw new Error('There is no node:crypto here')
})

// `Buffer` is back before anything is expected, as the test runner uses it.
const withoutBuffer = async <T>(run: () => Promise<T>) => {
  vi.stubGlobal('Buffer', undefined)
  return await run().finally(() => vi.unstubAllGlobals())
}

it('signs and checks files', async () => {
  const verified = await withoutBuffer(async () => {
    const signer = createSigner('secret')
    return signer.verify('download', ['a.pdf'], await signer.sign('download', ['a.pdf']))
  })
  expect(verified).toBe(true)
})

it('makes and takes the bot check of a public form', async () => {
  const verdict = await withoutBuffer(async () => {
    const challenges = createFormChallenges('secret', memorySingleUse(), { difficulty: { min: 1, max: 5 } })
    const challenge = await challenges.issue('contact')
    return challenges.verify('contact', { challenge, solution: await solveChallenge({ challenge, deriveKey: deriveProofKey }) })
  })
  expect(verdict).toBe('ok')
})

it('makes and reads invitation, unsubscribe and join tokens, and the feedback secret', async () => {
  const invitation = { id: 'inv_1', expiresAt: new Date('2026-08-02T00:00:00Z') }
  const target = { recipient: 'ada@example.com', topic: 'news' }
  const read = await withoutBuffer(async () => {
    const key = await unsubscribeKey('secret')
    return [
      await verifyInvitationToken('secret', await invitationToken('secret', invitation), invitation),
      await readUnsubscribeToken(key, await signUnsubscribeToken(key, target)),
      await joinKeySession('ticket key', await joinKey('ticket key', 'anonymous:1')),
      (await mailFeedbackSecret('secret')).length,
    ]
  })
  expect(read).toEqual([true, target, 'anonymous:1', 50])
})
