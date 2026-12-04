import { describe, expect, it } from 'vitest'
import { countingLimiter } from '../limits/testing/counting-limiter'
import { authRateLimitStorage } from './auth-rate-limit-storage'

describe('authRateLimitStorage', () => {
  it("counts Better Auth's keys under auth|, allowing up to the rule's max and refusing past it with the seconds to wait", async () => {
    const { limiter, keys } = countingLimiter()
    const storage = authRateLimitStorage(limiter)
    const rule = { window: 60, max: 2 }
    expect(await storage.consume('203.0.113.7|/sign-in/email', rule)).toEqual({ allowed: true, retryAfter: null })
    expect(await storage.consume('203.0.113.7|/sign-in/email', rule)).toEqual({ allowed: true, retryAfter: null })
    expect(await storage.consume('203.0.113.7|/sign-in/email', rule)).toEqual({ allowed: false, retryAfter: 60 })
    expect(keys).toEqual(Array(3).fill('auth|203.0.113.7|/sign-in/email'))
  })
})
