// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FunctionData, Refresh, Text, type LayoutNode } from '@protobase/layout'
import { ClientProvider } from '../../../data/api-provider'
import { MetaContext } from '../../../data/meta-context'
import { functionReadKey } from '../../dialogs/flow-steps'
import { RenderNode } from '../render-node'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

// On a clock of the test's own, in short steps, as what a read changes draws at the end of each
const wait = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += 2) await act(() => vi.advanceTimersByTimeAsync(2))
}

// A page waiting for a payment, that remembers `remembered` from `age` ms ago; the server answers its reads in turn, the
// last of them from then on
const waitsFor = async (answers: boolean[], { remembered, age = 60_000, times = 4 }: { remembered?: boolean; age?: number; times?: number } = {}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } })
  if (remembered !== undefined) queryClient.setQueryData(functionReadKey('', 'billing', {}), { active: remembered }, { updatedAt: Date.now() - age })
  let reads = 0
  const client = {
    invoke: async () => ({ active: answers[Math.min(reads++, answers.length - 1)] }),
  } as never
  const tree = FunctionData({ name: 'billing', function: 'billing', children: Refresh({ every: 0.05, until: '@data.billing.active = true', times, ranOut: Text({ children: 'Ran out' }), children: Text({ children: 'Waiting' }) }) })
  const host = document.createElement('div')
  const drawn = new Set<string>()
  new MutationObserver(() => drawn.add(host.textContent)).observe(host, { childList: true, subtree: true, characterData: true })
  const root = createRoot(host)
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <ClientProvider client={client} resourceClient={() => client}>
          <MetaContext.Provider value={{ resources: {}, views: {}, dialogs: [] } as never}>
            <RenderNode node={tree as LayoutNode} at="" />
          </MetaContext.Provider>
        </ClientProvider>
      </QueryClientProvider>,
    ),
  )
  await wait(500)
  await act(() => root.unmount())
  return { reads, ranOut: [...drawn].some((text) => text.includes('Ran out')) }
}

describe('a Refresh drawn on an answer the page remembered', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('reads on until the server says so itself', async () => {
    expect(await waitsFor([false, false, true], { remembered: true })).toEqual({ reads: 3, ranOut: false })
  })

  // The clock stands still while it answers, so the answer has the time the Refresh started at
  it('ends on the first answer that says the same', async () => {
    expect(await waitsFor([true], { remembered: true })).toEqual({ reads: 1, ranOut: false })
  })

  it('reads one too new to read again by itself', async () => {
    expect(await waitsFor([true], { remembered: true, age: 5000 })).toEqual({ reads: 1, ranOut: false })
  })

  it('never says it ran out when the last read said so', async () => {
    expect(await waitsFor([false, false, true], { remembered: false, age: 5000, times: 3 })).toEqual({ reads: 3, ranOut: false })
  })

  it('runs out when the server never says so', async () => {
    expect(await waitsFor([false], { remembered: true })).toMatchObject({ ranOut: true })
  })

  it('reads once more, then ends, where nothing was remembered and the first answer already said so', async () => {
    expect(await waitsFor([true])).toEqual({ reads: 2, ranOut: false })
  })
})
