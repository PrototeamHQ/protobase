import type { LimitRule, Limiter } from '../limiter'

/**
 * A limiter for unit tests of its callers: it counts each key's takes in this process with windows that never end, and
 * keeps the keys taken in order (`keys`). The shared one is `createLimiter`, which the Postgres tests cover.
 */
export const countingLimiter = () => {
  const counts = new Map<string, number>()
  const keys: string[] = []
  const limiter: Limiter = {
    take: async (key: string, { window, max }: LimitRule) => {
      keys.push(key)
      const count = (counts.get(key) ?? 0) + 1
      counts.set(key, count)
      return count <= max ? 0 : window
    },
    spent: async (key: string, { window, max }: LimitRule) => ((counts.get(key) ?? 0) >= max ? window : 0),
  }
  return { limiter, keys }
}
