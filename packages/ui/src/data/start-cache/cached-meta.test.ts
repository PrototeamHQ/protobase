import { QueryClient, dehydrate } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import type { AuthUser, SetupStatus } from '@protobase/client'
import { keys } from '../query-keys'
import { cachedMeta } from './cached-meta'
import { loadStartCache } from './start-cache'
import type { StartCacheStore } from './start-cache-store'

const memoryStore = (): StartCacheStore => {
  const records: Record<string, unknown> = {}
  return {
    read: async (key) => structuredClone(records[key]),
    write: async (key, value) => void (records[key] = structuredClone(value)),
    remove: async (keys) => keys.forEach((key) => delete records[key]),
  }
}

const status = { needsAdmin: false, signInMethods: ['password'], passwordReset: false, socialProviders: [], samlProviders: [] } satisfies SetupStatus
const ada = { user: { id: 'u1', email: 'ada@example.com', name: 'Ada' } as AuthUser, status }
const meta = { etag: '"m"', appName: 'Orders' }

const kept = (owner: string) => {
  const client = new QueryClient()
  client.setQueryData(keys.meta, meta)
  return { owner, used: {}, state: dehydrate(client) }
}

describe('the /meta the app draws its first frame from', () => {
  it("is the start cache's, for the person it was kept for", async () => {
    const cache = await loadStartCache(memoryStore(), '1.0.0')
    await cache.saveSession(ada)
    await cache.saveQueries(kept('user:u1'))
    expect(cachedMeta(cache)).toEqual(meta)
  })

  it('is none without a start cache, a session or a kept /meta', async () => {
    expect(cachedMeta(undefined)).toBeUndefined()
    const cache = await loadStartCache(memoryStore(), '1.0.0')
    expect(cachedMeta(cache)).toBeUndefined()
    await cache.saveSession(ada)
    expect(cachedMeta(cache)).toBeUndefined()
    await cache.saveQueries(kept('user:someone-else'))
    expect(cachedMeta(cache)).toBeUndefined()
  })
})
