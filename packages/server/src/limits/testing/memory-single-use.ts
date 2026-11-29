import type { SingleUse } from '../single-use'

/**
 * Single-use keys for unit tests of their callers, in this process; `now` is the clock they expire by. The shared ones
 * are `createSingleUse`'s, which the Postgres tests cover.
 */
export const memorySingleUse = (now: () => number = () => Date.now()): SingleUse => {
  const kept = new Map<string, { value: unknown; expiresAt: number }>()
  return {
    keep: async (key, value, expiresAt) => {
      kept.set(key, { value: structuredClone(value), expiresAt })
    },
    take: async (key) => {
      const entry = kept.get(key)
      kept.delete(key)
      if (!entry || entry.expiresAt <= now()) return
      return entry.value
    },
    claim: async (key, expiresAt) => {
      const entry = kept.get(key)
      if (entry && entry.expiresAt > now()) return false
      kept.set(key, { value: null, expiresAt })
      return true
    },
  }
}
