import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { gatherMs, liveRefresh } from './live-refresh'
import { keys, liveListMark } from './query-keys'

afterEach(() => void vi.useRealTimers())

// A query client with each key on screen, counting how often each is read.
const shownQueries = async (...queryKeys: (readonly unknown[])[]) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  const reads = new Map<string, number>()
  for (const queryKey of queryKeys) {
    const name = JSON.stringify(queryKey)
    new QueryObserver(queryClient, { queryKey, queryFn: async () => reads.set(name, (reads.get(name) ?? 0) + 1).get(name) }).subscribe(() => {})
  }
  await vi.waitFor(() => expect(reads.size).toBe(queryKeys.length))
  return { queryClient, reads: (queryKey: readonly unknown[]) => reads.get(JSON.stringify(queryKey)) }
}

describe('liveRefresh', () => {
  it('reads again at once every query of the resources that changed', async () => {
    const orders = keys.list('orders', '', '', 50, '')
    const order = keys.record('orders', '1')
    const count = keys.count('orders', 'customer_id = 7')
    const trend = keys.aggregate('orders', '{"groupBy":"created_at","filter":"customer_id = 7","granularity":"week"}')
    const customers = keys.list('customers', '', '', 50, '')
    const { queryClient, reads } = await shownQueries(orders, order, count, trend, customers)
    vi.useFakeTimers()
    liveRefresh(queryClient, () => false).changed(['orders'])
    await vi.advanceTimersByTimeAsync(0)
    vi.useRealTimers()
    await vi.waitFor(() => expect([reads(orders), reads(order), reads(count), reads(trend), reads(customers)]).toEqual([2, 2, 2, 2, 1]))
  })

  it('leaves a list that follows its own query to keep itself current', async () => {
    const orders = keys.list('orders', '', '', 50, '')
    const followed = [...orders, 'id,total', liveListMark, 0]
    const { queryClient, reads } = await shownQueries(orders, followed)
    vi.useFakeTimers()
    liveRefresh(queryClient, () => false).changed(['orders'])
    await vi.advanceTimersByTimeAsync(0)
    vi.useRealTimers()
    await vi.waitFor(() => expect(reads(orders)).toBe(2))
    expect(reads(followed)).toBe(1)
  })

  it('gathers the changes that follow a refresh and reads them again once, when the window ends', async () => {
    const orders = keys.list('orders', '', '', 50, '')
    const { queryClient, reads } = await shownQueries(orders)
    vi.useFakeTimers()
    const refresh = liveRefresh(queryClient, () => false)
    refresh.changed(['orders'])
    await vi.advanceTimersByTimeAsync(0)
    expect(reads(orders)).toBe(2)
    refresh.changed(['orders'])
    refresh.changed(['orders'])
    await vi.advanceTimersByTimeAsync(gatherMs - 1)
    expect(reads(orders)).toBe(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(reads(orders)).toBe(3)
    await vi.advanceTimersByTimeAsync(gatherMs * 2)
    expect(reads(orders)).toBe(3)
  })

  it('reads again at once a change that follows a quiet window', async () => {
    const orders = keys.list('orders', '', '', 50, '')
    const { queryClient, reads } = await shownQueries(orders)
    vi.useFakeTimers()
    const refresh = liveRefresh(queryClient, () => false)
    refresh.changed(['orders'])
    await vi.advanceTimersByTimeAsync(gatherMs)
    expect(reads(orders)).toBe(2)
    refresh.changed(['orders'])
    await vi.advanceTimersByTimeAsync(0)
    expect(reads(orders)).toBe(3)
  })

  it('reads again a query whose first fetch began before the change', async () => {
    const orders = keys.list('orders', '', '', 50, '')
    const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
    let version = 1
    const observer = new QueryObserver(queryClient, { queryKey: orders, queryFn: ({ signal }) => {
      const read = version
      return new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => resolve(read), 100)
        signal.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)))
      })
    } })
    observer.subscribe(() => {})
    version = 2
    liveRefresh(queryClient, () => false).changed(['orders'])
    await vi.waitFor(() => expect(queryClient.getQueryData(orders)).toBe(2))
  })

  it('lets a first fetch finish while changes keep coming', async () => {
    const orders = keys.list('orders', '', '', 50, '')
    vi.useFakeTimers()
    const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
    new QueryObserver(queryClient, { queryKey: orders, queryFn: () => new Promise<number>((resolve) => setTimeout(() => resolve(1), gatherMs + 100)) }).subscribe(() => {})
    const refresh = liveRefresh(queryClient, () => false)
    for (let notice = 0; notice < 4; notice++) {
      refresh.changed(['orders'])
      await vi.advanceTimersByTimeAsync(gatherMs)
    }
    expect(queryClient.getQueryData(orders)).toBe(1)
  })

  it('leaves a record under a form with unsaved changes as it is, only marked stale', async () => {
    const orders = keys.list('orders', '', '', 50, '')
    const order = keys.record('orders', '1')
    const { queryClient, reads } = await shownQueries(orders, order)
    vi.useFakeTimers()
    liveRefresh(queryClient, () => true).changed(['orders'])
    await vi.advanceTimersByTimeAsync(gatherMs)
    vi.useRealTimers()
    await vi.waitFor(() => expect(reads(orders)).toBe(2))
    expect(reads(order)).toBe(1)
    expect(queryClient.getQueryState(order)?.isInvalidated).toBe(true)
  })

  it('leaves a record as it is when a form holds it by the time its first fetch finishes', async () => {
    const order = keys.record('orders', '1')
    vi.useFakeTimers()
    const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
    let reads = 0
    new QueryObserver(queryClient, { queryKey: order, queryFn: () => new Promise<number>((resolve) => setTimeout(() => resolve(++reads), 100)) }).subscribe(() => {})
    let held = false
    liveRefresh(queryClient, () => held).changed(['orders'])
    held = true
    await vi.advanceTimersByTimeAsync(gatherMs)
    expect(reads).toBe(1)
    expect(queryClient.getQueryState(order)?.isInvalidated).toBe(true)
  })

  it("reads again exactly the planned reads of the resource that changed, a nested one with the records around it", async () => {
    const tasks = keys.planRead(['tasks'], { block: '/children/0', kind: 'list', resource: 'tasks', pageSize: 10, etag: false })
    const claims = keys.planRead(['task_claims', 'tasks'], { block: '/children/0/children/0', kind: 'list', resource: 'task_claims', filter: 'related(task_id, tasks.id, (), "", 10)', etag: false })
    const { queryClient, reads } = await shownQueries(tasks, claims)
    vi.useFakeTimers()
    const refresh = liveRefresh(queryClient, () => false)
    refresh.changed(['task_claims'])
    await vi.advanceTimersByTimeAsync(gatherMs)
    vi.useRealTimers()
    await vi.waitFor(() => expect([reads(tasks), reads(claims)]).toEqual([1, 2]))
    vi.useFakeTimers()
    refresh.changed(['tasks'])
    await vi.advanceTimersByTimeAsync(gatherMs)
    vi.useRealTimers()
    await vi.waitFor(() => expect([reads(tasks), reads(claims)]).toEqual([2, 3]))
  })
})
