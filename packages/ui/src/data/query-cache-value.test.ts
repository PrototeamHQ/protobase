import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { subscribeAfterRender } from './query-cache-value'

describe('hearing the query cache from a store', () => {
  it('hears a query added during a render only after it, as React allows', async () => {
    const client = new QueryClient()
    const changed = vi.fn()
    const stop = subscribeAfterRender(client.getQueryCache())(changed)
    // What a component does as it renders a query the cache does not hold yet
    client.getQueryCache().build(client, { queryKey: ['list', 'hosts'] })
    expect(changed).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(changed).toHaveBeenCalled())
    stop()
  })
})
