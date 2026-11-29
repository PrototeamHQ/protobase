import type { BetterAuthRateLimitStorage } from '@better-auth/core'
import type { Limiter } from '../limits/limiter'

/** Better Auth's rate limits as takes of `limiter`, each key under `auth|`, so no other limit shares its count. */
export const authRateLimitStorage = (limiter: Limiter): BetterAuthRateLimitStorage => ({
  consume: async (key, rule) => {
    const wait = await limiter.take(`auth|${key}`, rule)
    return wait === 0 ? { allowed: true, retryAfter: null } : { allowed: false, retryAfter: wait }
  },
})
