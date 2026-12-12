import { QueryClient } from '@tanstack/react-query'
import type { QueryRowChange } from '@protobase/client'
import { describe, expect, it, vi } from 'vitest'
import { afterReads } from './after-reads'

const queryKey = ['list', 'messages']
const pages = (token: string) => ({ pages: [{ items: [], nextPageToken: '', totalSizeEstimate: 0, liveToken: token }], pageParams: [''] })
const row: QueryRowChange = { key: { id: '1' }, values: { id: '1' }, effect: 'enter' }

// A query client holding the list's pages read with token `t`, and a read of it that runs until `end` gives its pages.
const reading = () => {
  const queryClient = new QueryClient()
  queryClient.setQueryData(queryKey, pages('t'))
  let end: (token: string) => void = () => {}
  const read = queryClient.fetchQuery({ queryKey, staleTime: 0, queryFn: () => new Promise<ReturnType<typeof pages>>((resolve) => (end = (token) => resolve(pages(token)))) })
  return { queryClient, end: async (token: string) => (end(token), await read) }
}

describe('afterReads', () => {
  it('applies the rows at once while no read of the list runs', () => {
    const queryClient = new QueryClient()
    const apply = vi.fn()
    afterReads(queryClient, queryKey, apply).onRows([row])
    expect(apply).toHaveBeenCalledWith([row])
  })

  it('holds the rows that come while a read runs, and applies them once it ends with the same token', async () => {
    const { queryClient, end } = reading()
    const apply = vi.fn()
    const rows = afterReads(queryClient, queryKey, apply)
    rows.onRows([row])
    rows.onRows([{ ...row, effect: 'leave' }])
    expect(apply).not.toHaveBeenCalled()
    await end('t')
    expect(apply).toHaveBeenCalledExactlyOnceWith([row, { ...row, effect: 'leave' }])
  })

  it('drops the rows held when the read gave a new token, which follows on from its own read', async () => {
    const { queryClient, end } = reading()
    const apply = vi.fn()
    afterReads(queryClient, queryKey, apply).onRows([row])
    await end('t2')
    expect(apply).not.toHaveBeenCalled()
  })
})
