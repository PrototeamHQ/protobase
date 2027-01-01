import { createChallenge, randomInt, verifySolution, type Challenge, type Solution } from 'altcha-lib'
import { deriveKey as deriveProofKey } from 'altcha-lib/algorithms/web/sha'
import { bytesToHex } from '../hash'
import type { SingleUse } from '../limits/single-use'
import { deriveKey } from '../secrets/derive-key'

/**
 * How many SHA-256 rounds a visitor's browser runs to send a form: the challenge is made for one count in this range,
 * and the solver counts up to it. About a second in Chromium on a current laptop: 0.4 s at the low end and 1.1 s at
 * the high end, measured on an Apple M1 Pro.
 */
export const formDifficulty: Difficulty = { min: 50_000, max: 100_000 }

/** The range of rounds a challenge is made for. */
export type Difficulty = { min: number; max: number }

/** A solved challenge, as a form submission carries it. */
export type FormProof = { challenge: Challenge; solution: Solution }

export type ProofVerdict = 'ok' | 'invalid' | 'expired' | 'replayed'

const expiresInSeconds = 5 * 60

const isProof = (value: unknown): value is FormProof => {
  if (typeof value !== 'object' || value === null) return false
  const { challenge, solution } = value as Record<string, unknown>
  return typeof challenge === 'object' && challenge !== null && typeof (challenge as Challenge).parameters === 'object' && typeof solution === 'object' && solution !== null
}

/**
 * The bot check of public forms: a signed proof-of-work challenge (ALTCHA) per submission, made for one form and valid
 * for five minutes, which verifies once. The secret signs the challenges, so they verify on every instance that shares it,
 * and `used` keeps the spent ones, so one spent on any instance is spent on all.
 */
export const createFormChallenges = (secret: string, used: SingleUse, { difficulty = formDifficulty, now = Date.now }: { difficulty?: Difficulty; now?: () => number } = {}) => {
  // One key per purpose: the challenge and its key are signed apart.
  const keys = (async () => ({
    hmacSignatureSecret: bytesToHex(await deriveKey(secret, 'protobase forms challenge')),
    hmacKeySignatureSecret: bytesToHex(await deriveKey(secret, 'protobase forms key')),
  }))()

  const issue = async (form: string): Promise<Challenge> =>
    createChallenge({
      algorithm: 'SHA-256',
      cost: 1,
      deriveKey: deriveProofKey,
      counter: randomInt(difficulty.max, difficulty.min),
      data: { form },
      expiresAt: Math.floor(now() / 1000) + expiresInSeconds,
      ...(await keys),
    })

  const verify = async (form: string, proof: unknown): Promise<ProofVerdict> => {
    if (!isProof(proof) || proof.challenge.parameters.data?.form !== form) return 'invalid'
    const result = await verifySolution({ challenge: proof.challenge, solution: proof.solution, deriveKey: deriveProofKey, ...(await keys) })
    if (result.expired) return 'expired'
    if (!result.verified) return 'invalid'
    // At the very moment it expires the check above still takes it, and the claim would call it used
    const expiresAt = proof.challenge.parameters.expiresAt! * 1000
    if (expiresAt <= Date.now()) return 'expired'
    // The signature covers the challenge's random nonce and salt, so it names this challenge alone
    return (await used.claim(`forms|${proof.challenge.signature!}`, expiresAt)) ? 'ok' : 'replayed'
  }

  return { issue, verify }
}

export type FormChallenges = ReturnType<typeof createFormChallenges>
